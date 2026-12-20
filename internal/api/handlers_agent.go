package api

import (
	"crypto/subtle"
	"github.com/mist-project/mist/internal/storage"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/ipxe"
	"github.com/mist-project/mist/internal/models"
)

func (s *Server) handleServeBootFile(w http.ResponseWriter, r *http.Request) {
	file := chi.URLParam(r, "file")
	switch file {
	case "snponly.efi", "ipxe.efi", "undionly.kpxe", "vmlinuz-mist", "initramfs-mist.cpio.zst", "mist.ipxe":
	default:
		http.NotFound(w, r)
		return
	}
	fullPath := filepath.Join(s.cfg.TFTPDir, file)
	if info, err := os.Lstat(fullPath); err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	http.ServeFile(w, r, fullPath)
}

func (s *Server) handleIPXEBGGet(w http.ResponseWriter, r *http.Request) {
	customPath := filepath.Join(s.cfg.DataDir, "pxe-bg.png")
	if data, err := os.ReadFile(customPath); err == nil {
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(data)
		return
	}

	pxe := s.store.GetPXESettings()
	pngData, err := ipxe.RenderBackgroundPNG(pxe.Theme)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = w.Write(pngData)
}

func (s *Server) handleIPXEBoot(w http.ResponseWriter, r *http.Request) {
	mac := db.NormalizeMAC(r.URL.Query().Get("mac"))
	bootif := db.NormalizeMAC(r.URL.Query().Get("bootif"))
	if mac == "" {
		mac = bootif
	}
	arch := r.URL.Query().Get("arch")
	mode := r.URL.Query().Get("mode")

	ctx := ipxe.BootContext{
		ServerURL:  s.publicURLForRequest(r),
		AgentToken: s.grant("register", mac, 0),
		MAC:        mac,
		BootIF:     bootif,
		Arch:       arch,
		BootMode:   mode,
		PXE:        s.store.GetPXESettings(),
	}

	if mac != "" {
		if host, err := s.store.FindHostByMAC(mac); err == nil && host.Enabled {
			ctx.Host = host
			ip, _, _ := net.SplitHostPort(r.RemoteAddr)
			s.store.TouchHostSeen(host.ID, ip)
			if task, err := s.store.GetPendingTaskForHost(host.ID); err == nil && task.Status == "pending" {
				task.Token = s.grant("claim", mac, task.ID)
				ctx.Task = task
				ctx.Image, _ = s.store.GetImage(task.ImageID)
				if task.MulticastSessionID != nil {
					ctx.Mcast, _ = s.store.GetMulticastSession(*task.MulticastSessionID)
				}
			}
		}
	}

	if ctx.Task == nil {
		ctx.Images, _ = s.store.ListImages()
		ctx.ActiveMcasts, _ = s.store.ListActiveMulticastSessions()
	}

	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, ipxe.RenderScript(ctx))
}

func (s *Server) handleIPXEQuickDeploy(w http.ResponseWriter, r *http.Request) {
	s.handleIPXEQuickTask(w, r, "deploy")
}

func (s *Server) handleIPXEQuickCapture(w http.ResponseWriter, r *http.Request) {
	s.handleIPXEQuickTask(w, r, "capture")
}

func (s *Server) handleIPXEQuickTask(w http.ResponseWriter, r *http.Request, taskType string) {
	if !s.allowQuick(w, r, taskType) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	mac := db.NormalizeMAC(r.URL.Query().Get("mac"))
	imageID, err := strconv.ParseInt(r.URL.Query().Get("image_id"), 10, 64)
	if mac == "" || err != nil || imageID <= 0 {
		http.Error(w, "invalid mac or image_id", http.StatusBadRequest)
		return
	}

	img, err := s.store.GetImage(imageID)
	if err != nil {
		http.Error(w, "image not found", http.StatusNotFound)
		return
	}
	if !img.IsEnabled || (taskType == "deploy" && img.CapturedAt == nil) {
		http.Error(w, "image not available", http.StatusConflict)
		return
	}
	if taskType == "capture" && img.IsProtected {
		http.Error(w, "image is protected", http.StatusForbidden)
		return
	}

	host, err := s.store.FindHostByMAC(mac)
	if err != nil || !host.Enabled {
		http.Error(w, "registered and enabled host required", http.StatusForbidden)
		return
	}

	task, err := s.store.CreateTask(taskType, host.ID, host.RoomID, img.ID, nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	s.hub.Broadcast("task_update", task)
	s.store.AddAuditLog("pxe-client", "pxe_"+taskType, host.Name, img.Name, r.RemoteAddr)

	task.Token = s.grant("claim", mac, task.ID)
	script := ipxe.RenderScript(ipxe.BootContext{
		ServerURL: s.publicURLForRequest(r),
		PXE:       s.store.GetPXESettings(),
		MAC:       mac, Host: host,
		Task:  task,
		Image: img,
	})
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, script)
}

func (s *Server) handleIPXEJoinMulticast(w http.ResponseWriter, r *http.Request) {
	if !s.allowQuick(w, r, "multicast") {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	mac := db.NormalizeMAC(r.URL.Query().Get("mac"))
	sessionID, err := strconv.ParseInt(r.URL.Query().Get("session_id"), 10, 64)
	if mac == "" || err != nil || sessionID <= 0 {
		http.Error(w, "invalid mac or session_id", http.StatusBadRequest)
		return
	}
	ms, err := s.store.GetMulticastSession(sessionID)
	if err != nil || ms.Status != "waiting" || ms.CurrentPartition > 0 {
		http.Error(w, "multicast session not found", http.StatusNotFound)
		return
	}
	img, err := s.store.GetImage(ms.ImageID)
	if err != nil {
		http.Error(w, "image not found", http.StatusNotFound)
		return
	}
	host, err := s.store.FindHostByMAC(mac)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	task, err := s.mcast.Join(ms.ID, host)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	s.hub.Broadcast("task_update", task)

	task.Token = s.grant("claim", mac, task.ID)
	script := ipxe.RenderScript(ipxe.BootContext{
		ServerURL: s.publicURLForRequest(r),
		PXE:       s.store.GetPXESettings(),
		MAC:       mac, Host: host,
		Task:  task,
		Image: img,
		Mcast: ms,
	})
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, script)
}

func (s *Server) allowQuick(w http.ResponseWriter, r *http.Request, action string) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	p := s.store.GetPXESettings()
	if (action == "deploy" && !p.ShowQuickImage) || (action == "capture" && !p.ShowCapture) || (action == "multicast" && !p.ShowMulticast) || p.DeployPIN == "" {
		return false
	}
	if r.ParseForm() != nil {
		return false
	}
	return VerifyPassword(p.DeployPIN, r.PostForm.Get("pin"))
}

func (s *Server) handleAgentRooms(w http.ResponseWriter, r *http.Request) {
	if !s.validAgentToken(r) {
		writeError(w, http.StatusUnauthorized, "invalid agent token")
		return
	}
	rooms, err := s.store.ListRooms()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rooms)
}

func (s *Server) handleAgentImages(w http.ResponseWriter, r *http.Request) {
	if !s.validAgentToken(r) {
		writeError(w, http.StatusUnauthorized, "invalid agent token")
		return
	}
	images, err := s.store.ListImages()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, images)
}

func (s *Server) handleAgentRegister(w http.ResponseWriter, r *http.Request) {
	if !s.validAgentToken(r) {
		writeError(w, http.StatusUnauthorized, "invalid agent token")
		return
	}

	var req struct {
		Board         string           `json:"board_model"`
		Disks         []models.Disk    `json:"disks"`
		PrimaryMAC    string           `json:"primary_mac"`
		Name          string           `json:"name"`
		RoomID        *int64           `json:"room_id"`
		ImageID       *int64           `json:"image_id"`
		AssetTag      string           `json:"asset_tag"`
		Notes         string           `json:"notes"`
		IPAddress     string           `json:"ip_address"`
		Arch          string           `json:"arch"`
		BootMode      string           `json:"boot_mode"`
		Manufacturer  string           `json:"manufacturer"`
		ProductName   string           `json:"product_name"`
		SerialNumber  string           `json:"serial_number"`
		CPUModel      string           `json:"cpu_model"`
		RAMBytes      int64            `json:"ram_bytes"`
		DiskModel     string           `json:"disk_model"`
		DiskSizeBytes int64            `json:"disk_size_bytes"`
		NICs          []models.HostNIC `json:"nics"`
	}
	if err := decodeJSON(r, &req); err != nil || db.NormalizeMAC(req.PrimaryMAC) == "" {
		writeError(w, http.StatusBadRequest, "primary_mac is required")
		return
	}

	mac := db.NormalizeMAC(req.PrimaryMAC)
	claims, _ := verifySession(s.cfg.JWTSecret+":pxe:"+s.cfg.AgentToken, r.Header.Get("X-Mist-Agent-Token"))
	var host *models.Host
	var err error
	bootFound := false
	for _, nic := range append(req.NICs, models.HostNIC{MACAddress: mac}) {
		norm := db.NormalizeMAC(nic.MACAddress)
		if norm == "" {
			writeError(w, 400, "invalid MAC")
			return
		}
		if norm == claims.Username {
			bootFound = true
		}
		if found, e := s.store.FindHostByMAC(norm); e == nil {
			if host != nil && host.ID != found.ID {
				writeError(w, 409, "NICs belong to different hosts")
				return
			}
			host = found
		}
	}
	if !bootFound {
		writeError(w, 403, "BOOTIF not in inventory")
		return
	}
	if host != nil {
		known, e := s.store.FindHostByMAC(claims.Username)
		if e != nil || known.ID != host.ID {
			writeError(w, http.StatusConflict, "Link the new boot MAC to this workstation in the console first")
			return
		}
	}
	if host == nil {
		name := strings.TrimSpace(req.Name)
		if name == "" {
			name = "pc-" + strings.ReplaceAll(mac[9:], ":", "")
		}
		host, err = s.store.CreateHost(&models.Host{
			Name:            name,
			RoomID:          req.RoomID,
			ImageID:         req.ImageID,
			AssetTag:        req.AssetTag,
			Notes:           req.Notes,
			PrimaryMAC:      mac,
			IPAddress:       req.IPAddress,
			Arch:            req.Arch,
			BootMode:        req.BootMode,
			Manufacturer:    req.Manufacturer,
			ProductName:     req.ProductName,
			SerialNumber:    req.SerialNumber,
			CPUModel:        req.CPUModel,
			RAMBytes:        req.RAMBytes,
			DiskModel:       req.DiskModel,
			DiskSizeBytes:   req.DiskSizeBytes,
			NICs:            req.NICs,
			Enabled:         true,
			HostnameChanger: true,
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	} else if !host.Enabled {
		writeError(w, 403, "Host disabled")
		return
	}
	if err := s.store.UpdateHostInventory(
		host.ID, req.IPAddress, req.Arch, req.BootMode,
		req.Manufacturer, req.ProductName, req.SerialNumber, req.CPUModel,
		req.RAMBytes, req.DiskModel, req.DiskSizeBytes, req.NICs, req.Board, req.Disks,
	); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	host, err = s.store.GetHost(host.ID)
	if err != nil {
		writeError(w, 409, "Host changed")
		return
	}

	s.hub.Broadcast("host_seen", host)
	s.store.AddAuditLog("pxe-client", "host_register", host.Name, mac, r.RemoteAddr)
	writeJSON(w, http.StatusOK, host)
}

func (s *Server) handleAgentTaskProgress(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid task id")
		return
	}
	task, err := s.store.GetTask(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "task not found")
		return
	}
	if !s.validTaskToken(r, task) {
		writeError(w, http.StatusUnauthorized, "invalid task token")
		return
	}

	var req struct {
		Status           string  `json:"status"`
		ProgressPercent  float64 `json:"progress_percent"`
		SpeedBps         int64   `json:"speed_bps"`
		BytesTransferred int64   `json:"bytes_transferred"`
		BytesTotal       int64   `json:"bytes_total"`
		ETASeconds       int64   `json:"eta_seconds"`
		ActiveNIC        string  `json:"active_nic"`
		ActiveMAC        string  `json:"active_mac"`
		ErrorMessage     string  `json:"error_message"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if req.Status == "" {
		req.Status = "active"
	}
	if (req.Status != "active" && req.Status != "failed" && req.Status != "completed") || req.ProgressPercent < 0 || req.ProgressPercent > 100 || req.BytesTransferred < 0 || req.BytesTotal < 0 || req.SpeedBps < 0 {
		writeError(w, 400, "invalid progress")
		return
	}

	if err := s.store.UpdateTaskProgress(
		task.ID, req.Status, req.ProgressPercent, req.SpeedBps,
		req.BytesTransferred, req.BytesTotal, req.ETASeconds,
		req.ActiveNIC, db.NormalizeMAC(req.ActiveMAC), req.ErrorMessage,
	); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if updated, err := s.store.GetTask(task.ID); err == nil {
		s.hub.Broadcast("task_update", updated)
		writeJSON(w, http.StatusOK, updated)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleStreamManifestGet(w http.ResponseWriter, r *http.Request) {
	task, ok := s.authorizeStream(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "invalid stream token")
		return
	}
	img, err := s.store.GetImage(task.ImageID)
	if err != nil {
		writeError(w, 404, "image not found")
		return
	}
	manifest, err := s.storage.VerifiedManifest(r.Context(), img, false)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, manifest)
}

func (s *Server) handleStreamManifestPut(w http.ResponseWriter, r *http.Request) {
	task, ok := s.authorizeStream(r)
	if !ok || task == nil {
		writeError(w, http.StatusUnauthorized, "valid task token required")
		return
	}
	slug := storage.CaptureDir(task.ImageID, task.ID)
	var manifest models.ImageManifest
	if err := decodeJSON(r, &manifest); err != nil {
		writeError(w, http.StatusBadRequest, "invalid manifest json")
		return
	}
	img, e := s.store.GetImage(task.ImageID)
	if e != nil || manifest.PartitionNumber != img.PartitionNumber {
		writeError(w, 409, "Partition scope mismatch")
		return
	}
	volume, err := s.storage.Volume(img.Volume)
	if err != nil {
		writeError(w, 503, err.Error())
		return
	}
	manifest.Generation = task.ID
	if err := volume.Validate(r.Context(), slug, &manifest, true, true); err != nil {
		writeError(w, 400, err.Error())
		return
	}
	if err := volume.SaveManifest(slug, &manifest); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var sizeTotal, compressedTotal int64
	for _, p := range manifest.Partitions {
		sizeTotal += p.SizeBytes
		compressedTotal += p.CompressedBytes
	}
	if err := s.store.UpdateImageManifest(task.ImageID, &manifest, sizeTotal, compressedTotal); err != nil {
		writeError(w, 409, "Cannot publish capture")
		return
	}
	writeJSON(w, http.StatusOK, manifest)
}

func (s *Server) handleStreamCaptureFile(w http.ResponseWriter, r *http.Request) {
	task, ok := s.authorizeStream(r)
	if !ok || task == nil {
		writeError(w, http.StatusUnauthorized, "valid task token required")
		return
	}
	slug := storage.CaptureDir(task.ImageID, task.ID)
	filename := chi.URLParam(r, "filename")
	if !storage.StreamName(filename) {
		writeError(w, 400, "invalid upload name")
		return
	}
	if filename == "partition_table.sfdisk" || filename == "mbr_backup.bin" {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	}
	started := time.Now()
	lastReport := time.Now()

	img, err := s.store.GetImage(task.ImageID)
	if err != nil {
		writeError(w, 404, "image not found")
		return
	}
	volume, err := s.storage.Volume(img.Volume)
	if err != nil {
		writeError(w, 503, err.Error())
		return
	}
	written, err := volume.SaveStreamFile(slug, filename, r.Body, func(bytesSoFar int64) error {
		if time.Since(lastReport) >= time.Second {
			if !s.validTaskToken(r, task) {
				return http.ErrAbortHandler
			}
			elapsed := time.Since(started).Seconds()
			var speed int64
			if elapsed > 0 {
				speed = int64(float64(bytesSoFar) / elapsed)
			}

			_ = s.store.UpdateTaskProgress(task.ID, "active", task.ProgressPercent, speed, bytesSoFar, task.BytesTotal, 0, "", "", "")
			if updated, err := s.store.GetTask(task.ID); err == nil {
				s.hub.Broadcast("task_update", updated)
			}
			lastReport = time.Now()
		}
		return nil
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"file": filename, "bytes": written})
}

func (s *Server) handleStreamDeployFile(w http.ResponseWriter, r *http.Request) {
	task, ok := s.authorizeStream(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "invalid stream token")
		return
	}
	img, err := s.store.GetImage(task.ImageID)
	if err != nil {
		writeError(w, 404, "image not found")
		return
	}
	slug := storage.Generation(img)
	filename := chi.URLParam(r, "filename")
	if !storage.StreamName(filename) {
		writeError(w, 400, "invalid stream name")
		return
	}

	volume, err := s.storage.Volume(img.Volume)
	if err != nil {
		writeError(w, 503, err.Error())
		return
	}
	fullPath, err := volume.ImageFilePath(slug, filename)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	f, err := os.Open(fullPath)
	if err != nil {
		writeError(w, http.StatusNotFound, "file not found")
		return
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(stat.Size(), 10))
	w.WriteHeader(http.StatusOK)

	if task == nil {
		_, _ = io.Copy(w, f)
		return
	}

	started := time.Now()
	lastReport := time.Now()
	buf := make([]byte, 256*1024)
	var sent int64

	for {
		n, readErr := f.Read(buf)
		if n > 0 {
			wn, writeErr := w.Write(buf[:n])
			sent += int64(wn)
			if writeErr != nil {
				return
			}
			if time.Since(lastReport) >= time.Second {
				if !s.validTaskToken(r, task) {
					return
				}
				elapsed := time.Since(started).Seconds()
				var speed, eta int64
				if elapsed > 0 {
					speed = int64(float64(sent) / elapsed)
					if speed > 0 && stat.Size() > sent {
						eta = (stat.Size() - sent) / speed
					}
				}

				pct := float64(sent) / float64(stat.Size()) * 100
				_ = s.store.UpdateTaskProgress(task.ID, "active", pct, speed, sent, stat.Size(), eta, "", "", "")
				if updated, err := s.store.GetTask(task.ID); err == nil {
					s.hub.Broadcast("task_update", updated)
				}
				lastReport = time.Now()
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return
		}
	}
}

func (s *Server) grant(scope, mac string, id int64) string {
	token, _ := signSession(s.cfg.JWTSecret+":pxe:"+s.cfg.AgentToken, sessionClaims{Username: mac, Role: scope, UserID: id, Exp: time.Now().Add(10 * time.Minute).Unix()})
	return token
}
func (s *Server) validAgentToken(r *http.Request) bool {
	c, err := verifySession(s.cfg.JWTSecret+":pxe:"+s.cfg.AgentToken, r.Header.Get("X-Mist-Agent-Token"))
	return err == nil && c.Role == "register" && c.Username != ""
}
func (s *Server) handleClaim(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	c, e := verifySession(s.cfg.JWTSecret+":pxe:"+s.cfg.AgentToken, r.Header.Get("X-Mist-Task-Token"))
	if err != nil || e != nil || c.Role != "claim" || c.UserID != id {
		writeError(w, 401, "Invalid or expired boot ticket")
		return
	}
	h, err := s.store.FindHostByMAC(c.Username)
	if err != nil || !h.Enabled {
		writeError(w, 403, "Unknown or disabled host")
		return
	}
	pending, err := s.store.GetPendingTaskForHost(h.ID)
	if err != nil || pending.ID != id {
		writeError(w, 409, "Task unavailable")
		return
	}
	img, err := s.store.GetImage(pending.ImageID)
	if err != nil || img.PartitionNumber > 0 && r.Header.Get("X-Mist-Partition") != strconv.Itoa(img.PartitionNumber) {
		writeError(w, 409, "Incompatible client or partition scope")
		return
	}
	t, err := s.store.Claim(id, h.ID)
	if err != nil {
		writeError(w, 409, "Task unavailable or concurrency limit reached")
		return
	}
	s.hub.Broadcast("task_update", t)
	writeJSON(w, 200, map[string]string{"token": t.Token})
}
func (s *Server) handleHeartbeat(w http.ResponseWriter, r *http.Request) {
	id, _ := parseIDParam(r, "id")
	t, err := s.store.GetTaskByToken(r.Header.Get("X-Mist-Task-Token"))
	if err != nil || t.ID != id {
		writeError(w, 403, "Task stopped")
		return
	}
	part, _ := strconv.Atoi(r.URL.Query().Get("ready"))
	speed, _ := strconv.Atoi(r.URL.Query().Get("speed"))
	if part < 0 || part > 256 || speed < 0 || speed > 1000000 || s.store.Heartbeat(id, part, speed) != nil {
		writeError(w, 409, "Task stopped")
		return
	}
	current := 0
	if t.MulticastSessionID != nil {
		ms, err := s.store.GetMulticastSession(*t.MulticastSessionID)
		if err != nil || ms.FinishedAt != nil {
			writeError(w, 409, "Session ended")
			return
		}
		current = ms.CurrentPartition
	}
	writeJSON(w, 200, map[string]int{"partition": current})
}
func (s *Server) validTaskToken(r *http.Request, t *models.Task) bool {
	current, err := s.store.GetTaskByToken(r.Header.Get("X-Mist-Task-Token"))
	return err == nil && current.ID == t.ID && subtle.ConstantTimeCompare([]byte(t.Token), []byte(current.Token)) == 1
}
func (s *Server) authorizeStream(r *http.Request) (*models.Task, bool) {
	t, err := s.store.GetTaskByToken(r.Header.Get("X-Mist-Task-Token"))
	if err != nil || ((r.Method == http.MethodGet) != (t.Type == "deploy" || t.Type == "multicast_deploy")) {
		return nil, false
	}
	img, err := s.store.GetImage(t.ImageID)
	if err != nil || !img.IsEnabled || img.Slug != chi.URLParam(r, "slug") || !storage.ValidSlug(img.Slug) || (t.Type == "capture" && (img.IsProtected || storage.Generation(img) == storage.CaptureDir(img.ID, t.ID))) {
		return nil, false
	}
	return t, true
}
func (s *Server) publicURLForRequest(_ *http.Request) string {
	s.cfgMu.RLock()
	defer s.cfgMu.RUnlock()
	return strings.TrimRight(s.cfg.PublicURL, "/")
}
func (s *Server) handleVerifyImage(w http.ResponseWriter, r *http.Request) {
	id, _ := parseIDParam(r, "id")
	img, err := s.store.GetImage(id)
	if err != nil {
		writeError(w, 404, "Image not found")
		return
	}
	manifest, err := s.storage.VerifiedManifest(r.Context(), img, true)
	if err != nil {
		writeError(w, 409, err.Error())
		return
	}
	writeJSON(w, 200, map[string]bool{"sha256": len(manifest.SHA256) > 0})
}
