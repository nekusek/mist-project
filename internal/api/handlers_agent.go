package api

import (
	"fmt"
	"io"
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
	file := filepath.Base(chi.URLParam(r, "file"))
	if file == "." || file == ".." {
		http.NotFound(w, r)
		return
	}
	fullPath := filepath.Join(s.cfg.TFTPDir, file)
	if _, err := os.Stat(fullPath); err != nil {
		http.NotFound(w, r)
		return
	}
	http.ServeFile(w, r, fullPath)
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
		AgentToken: s.cfg.AgentToken,
		MAC:        mac,
		BootIF:     bootif,
		Arch:       arch,
		BootMode:   mode,
	}

	if mac != "" {
		if host, err := s.store.FindHostByMAC(mac); err == nil {
			ctx.Host = host
			s.store.TouchHostSeen(host.ID, r.RemoteAddr)
			if task, err := s.store.GetPendingTaskForHost(host.ID); err == nil {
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
	}

	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, ipxe.RenderScript(ctx))
}

func (s *Server) handleIPXEQuickDeploy(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("token") != s.cfg.AgentToken {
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

	host, err := s.store.FindHostByMAC(mac)
	if err != nil {
		host, err = s.store.CreateHost(&models.Host{
			Name:       "host-" + strings.ReplaceAll(mac, ":", ""),
			PrimaryMAC: mac,
		})
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}

	if existing, err := s.store.GetPendingTaskForHost(host.ID); err == nil && existing != nil {
		_ = s.store.CancelTask(existing.ID)
	}

	task, err := s.store.CreateTask("deploy", host.ID, host.RoomID, img.ID, nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	s.hub.Broadcast("task_update", task)

	script := ipxe.RenderScript(ipxe.BootContext{
		ServerURL:  s.publicURLForRequest(r),
		AgentToken: s.cfg.AgentToken,
		MAC:        mac,
		Host:       host,
		Task:       task,
		Image:      img,
	})
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, script)
}

func (s *Server) handleAgentRegister(w http.ResponseWriter, r *http.Request) {
	if !s.validAgentToken(r) {
		writeError(w, http.StatusUnauthorized, "invalid agent token")
		return
	}

	var req struct {
		PrimaryMAC    string           `json:"primary_mac"`
		Name          string           `json:"name"`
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
	host, err := s.store.FindHostByMAC(mac)
	if err != nil {
		name := strings.TrimSpace(req.Name)
		if name == "" {
			name = "pc-" + strings.ReplaceAll(mac[9:], ":", "")
		}
		host, err = s.store.CreateHost(&models.Host{
			Name:          name,
			PrimaryMAC:    mac,
			IPAddress:     req.IPAddress,
			Arch:          req.Arch,
			BootMode:      req.BootMode,
			Manufacturer:  req.Manufacturer,
			ProductName:   req.ProductName,
			SerialNumber:  req.SerialNumber,
			CPUModel:      req.CPUModel,
			RAMBytes:      req.RAMBytes,
			DiskModel:     req.DiskModel,
			DiskSizeBytes: req.DiskSizeBytes,
			NICs:          req.NICs,
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	} else {
		if err := s.store.UpdateHostInventory(
			host.ID, req.IPAddress, req.Arch, req.BootMode,
			req.Manufacturer, req.ProductName, req.SerialNumber, req.CPUModel,
			req.RAMBytes, req.DiskModel, req.DiskSizeBytes, req.NICs,
		); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		host, _ = s.store.GetHost(host.ID)
	}

	s.hub.Broadcast("host_seen", host)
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
	if _, ok := s.authorizeStream(r); !ok {
		writeError(w, http.StatusUnauthorized, "invalid stream token")
		return
	}
	slug := chi.URLParam(r, "slug")
	manifest, err := s.storage.LoadManifest(slug)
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
	slug := chi.URLParam(r, "slug")
	var manifest models.ImageManifest
	if err := decodeJSON(r, &manifest); err != nil {
		writeError(w, http.StatusBadRequest, "invalid manifest json")
		return
	}
	if err := s.storage.SaveManifest(slug, &manifest); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var sizeTotal, compressedTotal int64
	for _, p := range manifest.Partitions {
		sizeTotal += p.SizeBytes
		compressedTotal += p.CompressedBytes
	}
	_ = s.store.UpdateImageManifest(task.ImageID, &manifest, sizeTotal, compressedTotal)
	writeJSON(w, http.StatusOK, manifest)
}

func (s *Server) handleStreamCaptureFile(w http.ResponseWriter, r *http.Request) {
	task, ok := s.authorizeStream(r)
	if !ok || task == nil {
		writeError(w, http.StatusUnauthorized, "valid task token required")
		return
	}
	slug := chi.URLParam(r, "slug")
	filename := chi.URLParam(r, "filename")

	started := time.Now()
	lastReport := time.Now()

	written, err := s.storage.SaveStreamFile(slug, filename, r.Body, func(bytesSoFar int64) {
		if time.Since(lastReport) >= time.Second {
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
	slug := chi.URLParam(r, "slug")
	filename := chi.URLParam(r, "filename")

	fullPath, err := s.storage.ImageFilePath(slug, filename)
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

func (s *Server) validAgentToken(r *http.Request) bool {
	tok := r.Header.Get("X-Mist-Agent-Token")
	if tok == "" {
		tok = r.URL.Query().Get("token")
	}
	return tok != "" && tok == s.cfg.AgentToken
}

func (s *Server) validTaskToken(r *http.Request, task *models.Task) bool {
	tok := r.Header.Get("X-Mist-Task-Token")
	if tok == "" {
		tok = r.URL.Query().Get("token")
	}
	return tok != "" && tok == task.Token
}

func (s *Server) authorizeStream(r *http.Request) (*models.Task, bool) {
	if s.validAgentToken(r) {
		return nil, true
	}
	tok := r.Header.Get("X-Mist-Task-Token")
	if tok == "" {
		tok = r.URL.Query().Get("token")
	}
	if tok == "" {
		return nil, false
	}
	task, err := s.store.GetTaskByToken(tok)
	if err != nil {
		return nil, false
	}
	return task, true
}

func (s *Server) publicURLForRequest(r *http.Request) string {
	if s.cfg.PublicURL != "" && !strings.Contains(s.cfg.PublicURL, "localhost") {
		return strings.TrimRight(s.cfg.PublicURL, "/")
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if r.Host != "" {
		return fmt.Sprintf("%s://%s", scheme, r.Host)
	}
	return strings.TrimRight(s.cfg.PublicURL, "/")
}
