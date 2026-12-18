package multicast

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/ws"
)

var (
	clientJoinRe = regexp.MustCompile(`(?i)new connection from`)
	bytesSentRe  = regexp.MustCompile(`bytes=\s*([0-9]+)`)
)

type StartRequest struct {
	RoomID       *int64 `json:"room_id"`
	ImageID      int64  `json:"image_id"`
	HostIDs      []int64 `json:"host_ids"`
	Interface    string `json:"interface"`
	McastAddr    string `json:"mcast_addr"`
	MinReceivers int    `json:"min_receivers"`
	MaxWaitSec   int    `json:"max_wait_sec"`
	MaxBitrate   string `json:"max_bitrate"`
	TTL          int    `json:"ttl"`
}

type runningSession struct {
	cancel context.CancelFunc
	cmd    *exec.Cmd
}

type Manager struct {
	store    *db.Store
	storage  *storage.Manager
	hub      *ws.Hub
	basePort int

	mu       sync.Mutex
	nextPort int
	active   map[int64]*runningSession
}

func NewManager(store *db.Store, st *storage.Manager, hub *ws.Hub, basePort int) *Manager {
	if basePort <= 0 {
		basePort = 9000
	}
	return &Manager{
		store:    store,
		storage:  st,
		hub:      hub,
		basePort: basePort,
		nextPort: basePort,
		active:   make(map[int64]*runningSession),
	}
}

func (m *Manager) ActiveCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.active)
}

func (m *Manager) allocatePort() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	p := m.nextPort
	m.nextPort += 2
	if m.nextPort > m.basePort+1000 {
		m.nextPort = m.basePort
	}
	return p
}

func (m *Manager) StartSession(req StartRequest) (*models.MulticastSession, error) {
	img, err := m.store.GetImage(req.ImageID)
	if err != nil {
		return nil, fmt.Errorf("image not found: %w", err)
	}
	manifest := img.Manifest
	if manifest == nil || len(manifest.Partitions) == 0 {
		loaded, err := m.storage.LoadManifest(img.Slug)
		if err != nil || len(loaded.Partitions) == 0 {
			return nil, fmt.Errorf("image %q has no captured partition manifest", img.Name)
		}
		manifest = loaded
	}

	defaults := m.store.GetMulticastDefaults("")
	if req.Interface == "" {
		req.Interface = defaults.Interface
	}
	if req.MinReceivers <= 0 {
		req.MinReceivers = defaults.MinReceivers
	}
	if req.MaxWaitSec <= 0 {
		req.MaxWaitSec = defaults.MaxWaitSec
	}
	if req.MaxBitrate == "" {
		req.MaxBitrate = defaults.MaxBitrate
	}
	if req.TTL <= 0 {
		req.TTL = defaults.TTL
	}
	if req.McastAddr == "" {
		req.McastAddr = "239.10.10.10"
	}

	port := m.allocatePort()
	ms, err := m.store.CreateMulticastSession(&models.MulticastSession{
		RoomID:          req.RoomID,
		ImageID:         req.ImageID,
		InterfaceName:   req.Interface,
		McastAddr:       req.McastAddr,
		Port:            port,
		MinReceivers:    req.MinReceivers,
		MaxWaitSec:      req.MaxWaitSec,
		MaxBitrate:      req.MaxBitrate,
		TTL:             req.TTL,
		TotalPartitions: len(manifest.Partitions),
	})
	if err != nil {
		return nil, err
	}

	hostIDs := req.HostIDs
	if len(hostIDs) == 0 && req.RoomID != nil {
		hosts, err := m.store.ListHosts(req.RoomID)
		if err == nil {
			for _, h := range hosts {
				hostIDs = append(hostIDs, h.ID)
			}
		}
	}
	for _, hid := range hostIDs {
		_, _ = m.store.CreateTask("multicast_deploy", hid, req.RoomID, req.ImageID, &ms.ID)
	}

	ctx, cancel := context.WithCancel(context.Background())
	m.mu.Lock()
	m.active[ms.ID] = &runningSession{cancel: cancel}
	m.mu.Unlock()

	go m.runSession(ctx, ms, img, manifest)
	m.broadcastSession(ms.ID)
	return ms, nil
}

func (m *Manager) CancelSession(sessionID int64) error {
	m.mu.Lock()
	rs, ok := m.active[sessionID]
	m.mu.Unlock()

	if ok {
		rs.cancel()
		if rs.cmd != nil && rs.cmd.Process != nil {
			_ = rs.cmd.Process.Kill()
		}
	}
	if err := m.store.UpdateMulticastSession(sessionID, "cancelled", 0, 0, 0, 0, 0, "cancelled by user"); err != nil {
		return err
	}
	_ = m.store.CancelTasksByMulticastSession(sessionID)
	m.broadcastSession(sessionID)
	return nil
}

func (m *Manager) runSession(ctx context.Context, ms *models.MulticastSession, img *models.Image, manifest *models.ImageManifest) {
	defer func() {
		m.mu.Lock()
		delete(m.active, ms.ID)
		m.mu.Unlock()
	}()

	totalBytes := img.CompressedBytes
	if totalBytes <= 0 {
		for _, p := range manifest.Partitions {
			totalBytes += p.CompressedBytes
		}
	}

	var sentPriorParts int64
	clientsConnected := 0

	for idx, part := range manifest.Partitions {
		if ctx.Err() != nil {
			return
		}
		partNum := idx + 1
		partPath, err := m.storage.ImageFilePath(img.Slug, part.FileName)
		if err != nil {
			_ = m.store.UpdateMulticastSession(ms.ID, "failed", clientsConnected, partNum, 0, 0, 0, err.Error())
			m.broadcastSession(ms.ID)
			return
		}
		stat, err := os.Stat(partPath)
		if err != nil {
			_ = m.store.UpdateMulticastSession(ms.ID, "failed", clientsConnected, partNum, 0, 0, 0, err.Error())
			m.broadcastSession(ms.ID)
			return
		}
		partSize := stat.Size()

		args := m.buildSenderArgs(ms, partPath, idx == 0)
		cmd := exec.CommandContext(ctx, "udp-sender", args...)
		stderr, _ := cmd.StderrPipe()
		stdout, _ := cmd.StdoutPipe()

		if err := cmd.Start(); err != nil {
			_ = m.store.UpdateMulticastSession(ms.ID, "failed", clientsConnected, partNum, 0, 0, 0, err.Error())
			m.broadcastSession(ms.ID)
			return
		}

		pid := cmd.Process.Pid
		m.mu.Lock()
		if rs, ok := m.active[ms.ID]; ok {
			rs.cmd = cmd
		}
		m.mu.Unlock()

		status := "waiting"
		if idx > 0 {
			status = "running"
		}
		_ = m.store.UpdateMulticastSession(ms.ID, status, clientsConnected, partNum, calcPct(sentPriorParts, totalBytes), 0, pid, "")
		m.broadcastSession(ms.ID)

		var partMu sync.Mutex
		partStart := time.Now()
		partSent := int64(0)

		parseOutput := func(r io.Reader) {
			scanner := bufio.NewScanner(r)
			for scanner.Scan() {
				line := scanner.Text()
				partMu.Lock()
				if clientJoinRe.MatchString(line) {
					clientsConnected++
					_ = m.store.UpdateMulticastSession(ms.ID, "waiting", clientsConnected, partNum, calcPct(sentPriorParts, totalBytes), 0, pid, "")
					m.broadcastSession(ms.ID)
				} else if matches := bytesSentRe.FindStringSubmatch(line); len(matches) == 2 {
					if v, err := strconv.ParseInt(matches[1], 10, 64); err == nil {
						partSent = v
						elapsed := time.Since(partStart).Seconds()
						var speed int64
						if elapsed > 0.5 {
							speed = int64(float64(partSent) / elapsed)
						}
						pct := calcPct(sentPriorParts+partSent, totalBytes)
						m.hub.RecordBandwidth(speed)
						_ = m.store.UpdateMulticastSession(ms.ID, "running", clientsConnected, partNum, pct, speed, pid, "")
						m.broadcastSession(ms.ID)
					}
				} else if strings.Contains(strings.ToLower(line), "starting transfer") {
					partStart = time.Now()
					_ = m.store.UpdateMulticastSession(ms.ID, "running", clientsConnected, partNum, calcPct(sentPriorParts, totalBytes), 0, pid, "")
					m.broadcastSession(ms.ID)
				}
				partMu.Unlock()
			}
		}

		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); parseOutput(stderr) }()
		go func() { defer wg.Done(); parseOutput(stdout) }()
		wg.Wait()

		if err := cmd.Wait(); err != nil {
			if ctx.Err() != nil {
				return
			}
			_ = m.store.UpdateMulticastSession(ms.ID, "failed", clientsConnected, partNum, calcPct(sentPriorParts+partSent, totalBytes), 0, 0, fmt.Sprintf("udp-sender partition %d failed: %v", partNum, err))
			m.broadcastSession(ms.ID)
			return
		}

		sentPriorParts += partSize
	}

	_ = m.store.UpdateMulticastSession(ms.ID, "completed", clientsConnected, len(manifest.Partitions), 100, 0, 0, "")
	m.broadcastSession(ms.ID)
}

func (m *Manager) buildSenderArgs(ms *models.MulticastSession, filePath string, firstPartition bool) []string {
	args := []string{
		"--file", filePath,
		"--portbase", strconv.Itoa(ms.Port),
		"--nopointopoint",
		"--ttl", strconv.Itoa(ms.TTL),
		"--rexmit-hello-interval", "1000",
	}
	if ms.InterfaceName != "" {
		args = append(args, "--interface", ms.InterfaceName)
	}
	if ms.McastAddr != "" {
		args = append(args, "--mcast-rdv-addr", ms.McastAddr)
	}
	if ms.MinReceivers > 0 {
		args = append(args, "--min-receivers", strconv.Itoa(ms.MinReceivers))
	}
	if firstPartition && ms.MaxWaitSec > 0 {
		args = append(args, "--max-wait", strconv.Itoa(ms.MaxWaitSec))
	} else if !firstPartition {
		args = append(args, "--max-wait", "15")
	}
	if ms.MaxBitrate != "" {
		args = append(args, "--max-bitrate", ms.MaxBitrate)
	}
	return args
}

func (m *Manager) broadcastSession(id int64) {
	if ms, err := m.store.GetMulticastSession(id); err == nil {
		m.hub.Broadcast("multicast_update", ms)
	}
}

func calcPct(done, total int64) float64 {
	if total <= 0 {
		return 0
	}
	pct := float64(done) / float64(total) * 100
	if pct > 100 {
		return 100
	}
	return pct
}
