package multicast

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"github.com/mist-project/mist/internal/wol"
	"net"
	"syscall"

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
	bytesSentRe = regexp.MustCompile(`bytes= *([0-9 ]+)`)
	retryRe     = regexp.MustCompile(`re-xmits= *([0-9]+)`)
	bitrateRe   = regexp.MustCompile(`^[1-9][0-9]{0,9}[kKmMgG]?$`)
)

func ValidBitrate(value string) bool { return value == "" || bitrateRe.MatchString(value) }

type StartRequest struct {
	Name         string  `json:"name"`
	Port         int     `json:"port"`
	Wake         bool    `json:"wake_hosts"`
	RoomID       *int64  `json:"room_id"`
	ImageID      int64   `json:"image_id"`
	HostIDs      []int64 `json:"host_ids"`
	Interface    string  `json:"interface"`
	McastAddr    string  `json:"mcast_addr"`
	MinReceivers int     `json:"min_receivers"`
	MaxWaitSec   int     `json:"max_wait_sec"`
	MaxBitrate   string  `json:"max_bitrate"`
	TTL          int     `json:"ttl"`
}

type runningSession struct {
	cancel context.CancelFunc
	port   int
	sealed bool
	done   chan struct{}
}

type Manager struct {
	store    *db.Store
	storage  *storage.Manager
	hub      *ws.Hub
	basePort int

	mu               sync.Mutex
	DefaultInterface string
	active           map[int64]*runningSession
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

		active: make(map[int64]*runningSession),
	}
}

func (m *Manager) ActiveCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.active)
}

func (m *Manager) allocatePort(want int) (int, error) {
	for p := m.basePort; p <= m.basePort+98 && p < 65535; p += 2 {
		if want != 0 && p != want {
			continue
		}
		used := false
		for _, rs := range m.active {
			if rs.port == p {
				used = true
				break
			}
		}
		if used {
			continue
		}
		a, e := net.ListenUDP("udp4", &net.UDPAddr{Port: p})
		if e != nil {
			continue
		}
		b, e := net.ListenUDP("udp4", &net.UDPAddr{Port: p + 1})
		a.Close()
		if e == nil {
			b.Close()
			return p, nil
		}
	}
	return 0, errors.New("No available UDP port pair in configured range")
}

func (m *Manager) StartSession(req StartRequest) (*models.MulticastSession, error) {
	img, err := m.store.GetImage(req.ImageID)
	if err != nil {
		return nil, fmt.Errorf("image not found: %w", err)
	}
	if !img.IsEnabled {
		return nil, errors.New("Image disabled")
	}
	if _, err := exec.LookPath("udp-sender"); err != nil {
		return nil, err
	}
	manifest, err := m.storage.VerifiedManifest(context.Background(), img, false)
	if err != nil {
		return nil, err
	}
	defaults := m.store.GetMulticastDefaults(m.DefaultInterface)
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
		req.McastAddr = defaults.Address
	}

	group := net.ParseIP(req.McastAddr)
	if group == nil || group.To4() == nil || group.To4()[0] != 239 || req.TTL > 255 || req.MaxWaitSec > 3600 || req.MinReceivers > 4096 || !ValidBitrate(req.MaxBitrate) || len(req.Name) > 100 {
		return nil, errors.New("Invalid multicast parameters (use 239.0.0.0/8)")
	}
	if req.Interface != "" {
		iface, e := net.InterfaceByName(req.Interface)
		if e != nil || iface.Flags&net.FlagUp == 0 {
			return nil, errors.New("Multicast interface unavailable")
		}
	}
	ids := req.HostIDs
	if len(ids) == 0 && req.RoomID != nil {
		hosts, err := m.store.ListHosts(req.RoomID)
		if err != nil {
			return nil, err
		}
		for _, h := range hosts {
			if h.Enabled {
				ids = append(ids, h.ID)
			}
		}
	}
	if len(ids) < req.MinReceivers {
		return nil, errors.New("Minimum receivers exceeds enabled host count")
	}
	for _, id := range ids {
		h, err := m.store.GetHost(id)
		if err != nil || !h.Enabled || (req.RoomID != nil && (h.RoomID == nil || *h.RoomID != *req.RoomID)) {
			return nil, errors.New("Invalid or disabled host for room")
		}
	}
	total := int64(0)
	for _, p := range manifest.Partitions {
		total += p.CompressedBytes
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	port, err := m.allocatePort(req.Port)
	if err != nil {
		return nil, err
	}
	ms, err := m.store.CreateMulticastSession(&models.MulticastSession{
		Name: strings.TrimSpace(req.Name), BytesTotal: total,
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
	}, ids)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	rs := &runningSession{cancel: cancel, port: port, done: make(chan struct{})}
	m.active[ms.ID] = rs
	go m.runSession(ctx, rs, ms, img, manifest)
	if req.Wake {
		for _, id := range ids {
			h, e := m.store.GetHost(id)
			if e != nil {
				continue
			}
			broadcast := "255.255.255.255"
			if h.RoomID != nil {
				if room, e := m.store.GetRoom(*h.RoomID); e == nil {
					broadcast = room.BroadcastIP
				}
			}
			if e = wol.Send(h.PrimaryMAC, m.store.WakeAddress(broadcast)); e != nil {
				m.store.AddAuditLog("multicast", "wol_failed", h.Name, e.Error(), "")
			}
		}
	}
	m.broadcastSession(ms.ID)
	return ms, nil
}

func (m *Manager) Join(id int64, h *models.Host) (*models.Task, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	rs := m.active[id]
	if rs == nil || rs.sealed {
		return nil, errors.New("Enrollment closed")
	}
	ms, err := m.store.GetMulticastSession(id)
	if err != nil {
		return nil, err
	}
	if ms.RoomID != nil && (h.RoomID == nil || *h.RoomID != *ms.RoomID) {
		return nil, errors.New("Different room")
	}
	return m.store.CreateTask("multicast_deploy", h.ID, h.RoomID, ms.ImageID, &id)
}

func (m *Manager) CancelSession(id int64) error {
	m.mu.Lock()
	rs := m.active[id]
	if rs != nil {
		rs.cancel()
	}
	m.mu.Unlock()
	if rs == nil {
		return errors.New("Session is no longer active")
	}
	<-rs.done
	return nil
}

func (m *Manager) Shutdown() {
	m.mu.Lock()
	var active []*runningSession
	for _, rs := range m.active {
		rs.cancel()
		active = append(active, rs)
	}
	m.mu.Unlock()
	for _, rs := range active {
		<-rs.done
	}
}

func (m *Manager) barrier(ctx context.Context, ms *models.MulticastSession, rs *runningSession, part int) (int, error) {
	deadline := time.Now().Add(time.Duration(ms.MaxWaitSec) * time.Second)
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	for {
		rows, err := m.store.Receivers(ms.ID)
		if err != nil {
			return 0, err
		}
		ready, expected := 0, 0
		for _, t := range rows {
			if t.Status == "failed" && t.ReadyPartition == 0 && part > 1 {
				continue
			}
			expected++
			switch t.Status {
			case "failed", "cancelled":
				return 0, fmt.Errorf("%s: %s %s", t.HostName, t.Status, t.ErrorMessage)
			case "completed":
				if part > ms.TotalPartitions {
					ready++
				} else {
					return 0, errors.New("Client finished prematurely")
				}
			case "active":
				if time.Since(t.UpdatedAt) > 90*time.Second {
					return 0, fmt.Errorf("Client %s disconnected", t.HostName)
				}
				if part <= ms.TotalPartitions && t.ReadyPartition == part {
					ready++
				}
			}
		}
		expired := time.Now().After(deadline)
		if ready >= ms.MinReceivers && (ready == expected || part == 1 && expired) {
			if part == 1 {
				m.mu.Lock()
				rs.sealed = true
				err = m.store.CloseEnrollment(ms.ID)
				m.mu.Unlock()
				if err != nil {
					return 0, err
				}
				ready = 0
				check, e := m.store.Receivers(ms.ID)
				if e != nil {
					return 0, e
				}
				for _, t := range check {
					if t.Status == "active" && t.ReadyPartition == 1 {
						ready++
					}
				}
				if ready < ms.MinReceivers {
					return 0, errors.New("Client left before transfer")
				}
			}
			return ready, nil
		}
		if expired {
			return 0, fmt.Errorf("Timeout waiting for clients (%d/%d ready)", ready, expected)
		}
		select {
		case <-ctx.Done():
			return 0, ctx.Err()
		case <-ticker.C:
		}
	}
}

func (m *Manager) runSession(ctx context.Context, rs *runningSession, ms *models.MulticastSession, img *models.Image, manifest *models.ImageManifest) {
	var sent, avg, retries int64
	var partNo, clients int
	var started time.Time
	var failure error
	defer func() {
		status, reason := "completed", ""
		if ctx.Err() != nil {
			status, reason = "cancelled", "Cancelled by administrator"
			_ = m.store.CancelTasksByMulticastSession(ms.ID)
		} else if failure != nil {
			status, reason = "failed", failure.Error()
		}
		_ = m.store.UpdateMulticastSession(ms.ID, status, clients, partNo, calcPct(sent, ms.BytesTotal), 0, 0, reason)
		_ = m.store.FailAbandoned(false)
		m.broadcastSession(ms.ID)
		rs.cancel()
		m.mu.Lock()
		delete(m.active, ms.ID)
		close(rs.done)
		m.mu.Unlock()
	}()
	for i, p := range manifest.Partitions {
		var expected int
		expected, failure = m.barrier(ctx, ms, rs, i+1)
		if failure != nil {
			return
		}
		partNo = i + 1
		clients = 0
		volume, err := m.storage.Volume(img.Volume)
		if err != nil {
			failure = err
			return
		}
		path, err := volume.ImageFilePath(storage.Generation(img), p.FileName)
		if err != nil {
			failure = err
			return
		}
		var previous, partRetries int64
		last := time.Now()
		failure = m.send(ctx, ms, path, expected, func(stat transfer) {
			clients = stat.clients
			now := time.Now()
			current := min(stat.sent, p.CompressedBytes)
			speed := int64(0)
			if stat.started && !started.IsZero() && now.After(last) {
				speed = int64(float64(current-previous) / now.Sub(last).Seconds())
			}
			if stat.started && started.IsZero() {
				started = now
			}
			if !started.IsZero() && now.Sub(started) > time.Second {
				avg = int64(float64(sent+current) / now.Sub(started).Seconds())
			}
			previous, last = current, now
			var retrans *int64
			if stat.retries != nil {
				partRetries = *stat.retries
				sum := retries + partRetries
				retrans = &sum
			}
			m.store.SetTransfer(ms.ID, sent+current, avg, retrans)
			status := "waiting"
			if stat.started {
				status = "running"
			}
			_ = m.store.UpdateMulticastSession(ms.ID, status, clients, partNo, calcPct(sent+current, ms.BytesTotal), max(speed, 0), stat.pid, "")
			m.broadcastSession(ms.ID)
		})
		if failure != nil {
			return
		}
		sent += p.CompressedBytes
		retries += partRetries
		if !started.IsZero() {
			avg = int64(float64(sent) / time.Since(started).Seconds())
		}
		m.store.SetTransfer(ms.ID, sent, avg, &retries)
		_ = m.store.UpdateMulticastSession(ms.ID, "running", clients, partNo, calcPct(sent, ms.BytesTotal), 0, 0, "")
		m.broadcastSession(ms.ID)
	}
	_, failure = m.barrier(ctx, ms, rs, partNo+1)
}

type transfer struct {
	pid, clients int
	sent         int64
	retries      *int64
	started      bool
	last         time.Time
	detail       string
}
type output struct {
	sync.Mutex
	stat transfer
	buf  []byte
}

func (o *output) Write(p []byte) (int, error) {
	o.Lock()
	defer o.Unlock()
	o.buf = append(o.buf, p...)
	for {
		n := bytes.IndexAny(o.buf, "\r\n")
		if n < 0 {
			if len(o.buf) > 8192 {
				o.buf = nil
			}
			break
		}
		line := string(o.buf[:n])
		o.buf = o.buf[n+1:]
		s := &o.stat
		switch {
		case strings.Contains(line, "New connection from"):
			s.clients++
		case strings.Contains(line, "Starting transfer"):
			s.started = true
			s.last = time.Now()
		case strings.Contains(line, "bytes="):
			if v := bytesSentRe.FindStringSubmatch(line); len(v) == 2 {
				sent, _ := strconv.ParseInt(strings.ReplaceAll(v[1], " ", ""), 10, 64)
				if sent > s.sent {
					s.sent = sent
					s.last = time.Now()
				}
			}
			if v := retryRe.FindStringSubmatch(line); len(v) == 2 {
				r, _ := strconv.ParseInt(v[1], 10, 64)
				s.retries = &r
			}
		case len(line) > 0:
			s.detail = line
		}
	}
	return len(p), nil
}
func (o *output) snapshot() transfer { o.Lock(); defer o.Unlock(); return o.stat }

func (m *Manager) send(ctx context.Context, ms *models.MulticastSession, path string, expected int, report func(transfer)) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	args := []string{"--file", path, "--portbase", strconv.Itoa(ms.Port), "--nokbd", "--nopointopoint", "--ttl", strconv.Itoa(ms.TTL), "--rexmit-hello-interval", "500", "--mcast-rdv-address", ms.McastAddr, "--mcast-data-address", ms.McastAddr, "--min-receivers", strconv.Itoa(expected), "--start-timeout", strconv.Itoa(ms.MaxWaitSec)}
	if ms.InterfaceName != "" {
		args = append(args, "--interface", ms.InterfaceName)
	}
	if ms.MaxBitrate != "" {
		args = append(args, "--max-bitrate", ms.MaxBitrate)
	}
	cmd := exec.CommandContext(ctx, "udp-sender", args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
	out := &output{}
	cmd.Stdout = out
	cmd.Stderr = out
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	start := time.Now()
	for {
		stat := out.snapshot()
		stat.pid = cmd.Process.Pid
		report(stat)
		select {
		case err := <-done:
			stat = out.snapshot()
			report(stat)
			if err != nil {
				return fmt.Errorf("udp-sender: %w (%s)", err, stat.detail)
			}
			if !stat.started || stat.clients < expected {
				return errors.New("Sender exited before quorum")
			}
			return nil
		case <-ctx.Done():
			<-done
			return ctx.Err()
		case <-tick.C:
			if !stat.started && time.Since(start) > time.Duration(ms.MaxWaitSec+3)*time.Second || stat.started && time.Since(stat.last) > 90*time.Second {
				cancel()
				<-done
				return errors.New("udp-sender timeout")
			}
			tasks, err := m.store.Receivers(ms.ID)
			if err != nil {
				cancel()
				<-done
				return err
			}
			for _, t := range tasks {
				if t.ReadyPartition > 0 && (t.Status == "cancelled" || t.Status == "failed" || t.Status == "active" && time.Since(t.UpdatedAt) > 90*time.Second) {
					cancel()
					<-done
					return fmt.Errorf("Client %s lost: %s", t.HostName, t.ErrorMessage)
				}
			}
		}
	}
}
func (m *Manager) broadcastSession(id int64) {
	if ms, e := m.store.GetMulticastSession(id); e == nil {
		m.hub.Broadcast("multicast_update", ms)
	}
}
func calcPct(done, total int64) float64 {
	if total <= 0 {
		return 0
	}
	return min(100, 100*float64(done)/float64(total))
}
