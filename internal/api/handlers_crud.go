package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/multicast"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/sysinit"
	"github.com/mist-project/mist/internal/wol"
)

func (s *Server) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	count, _ := s.store.CountUsers()
	setupRequired := count == 0

	var user *models.User
	if c, err := r.Cookie(sessionCookieName); err == nil && c.Value != "" {
		if claims, err := s.validSession(c.Value); err == nil {
			if u, err := s.store.GetUserByID(claims.UserID); err == nil {
				user = u
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"setup_required": setupRequired,
		"authenticated":  user != nil,
		"user":           user,
		"version":        s.version,
	})
}

func (s *Server) handleAuthSetup(w http.ResponseWriter, r *http.Request) {
	count, err := s.store.CountUsers()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if count > 0 {
		writeError(w, http.StatusConflict, "initial setup already completed")
		return
	}

	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if req.Username == "" || len(req.Password) < 8 || len(req.Password) > 72 {
		writeError(w, http.StatusBadRequest, "username required and password must be 8–72 bytes")
		return
	}

	hash, err := HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	user, err := s.store.CreateInitialAdmin(req.Username, hash)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.setSessionCookie(w, user)
	writeJSON(w, http.StatusCreated, map[string]any{"user": user})
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	user, err := s.store.GetUserByUsername(strings.TrimSpace(req.Username))
	if err != nil || !VerifyPassword(user.PasswordHash, req.Password) {
		s.store.AddAuditLog(req.Username, "login_failed", "auth", "invalid credentials", r.RemoteAddr)
		writeError(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if user.InitialCodeHash != "" {
		writeJSON(w, http.StatusOK, map[string]bool{"change_required": true})
		return
	}
	s.setSessionCookie(w, user)
	s.store.AddAuditLog(user.Username, "login", "auth", "session started", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleFirstPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    string `json:"username"`
		Password    string `json:"password"`
		Code        string `json:"code"`
		NewPassword string `json:"new_password"`
	}
	if decodeJSON(r, &req) != nil {
		writeError(w, 400, "invalid request body")
		return
	}
	user, err := s.store.GetUserByUsername(strings.TrimSpace(req.Username))
	if err != nil || user.InitialCodeHash == "" || !VerifyPassword(user.PasswordHash, req.Password) ||
		!VerifyPassword(user.InitialCodeHash, strings.ToUpper(strings.TrimSpace(req.Code))) {
		writeError(w, 401, "Check your installation code and credentials")
		return
	}
	if len(req.NewPassword) < 8 || len(req.NewPassword) > 72 || strings.TrimSpace(req.NewPassword) == "" || VerifyPassword(user.PasswordHash, req.NewPassword) {
		writeError(w, 400, "Choose a different password of 8–72 bytes")
		return
	}
	hash, err := HashPassword(req.NewPassword)
	if err != nil {
		writeError(w, 500, "Could not change password")
		return
	}
	if err = s.store.FinishFirstLogin(user, hash); err != nil {
		writeError(w, 409, "Sign in again")
		return
	}
	user.PasswordHash = hash
	user.InitialCodeHash = ""
	s.setSessionCookie(w, user)
	s.store.AddAuditLog(user.Username, "first_password", "auth", "", r.RemoteAddr)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (s *Server) handleAuthLogout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode, Secure: strings.HasPrefix(s.publicURLForRequest(nil), "https://"),
	})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) setSessionCookie(w http.ResponseWriter, user *models.User) {
	token, err := signSession(s.cfg.JWTSecret, sessionClaims{
		UserID: user.ID, Binding: sessionBinding(user.PasswordHash),
		Username: user.Username,
		Role:     user.Role,
		Exp:      time.Now().Add(24 * time.Hour).Unix(),
	})
	if err != nil {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   86400,
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode, Secure: strings.HasPrefix(s.publicURLForRequest(nil), "https://"),
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request) {
	rooms, _ := s.store.ListRooms()
	hosts, _ := s.store.ListHosts(nil)
	images, _ := s.store.ListImages()
	tasks, _ := s.store.ListTasks(20)
	mcasts, _ := s.store.ListMulticastSessions(10)

	activeTasks := 0
	for _, t := range tasks {
		if t.Status == "pending" || t.Status == "active" {
			activeTasks++
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"version":            s.version,
		"metrics":            s.Metrics.Snapshot(),
		"counts":             map[string]int{"rooms": len(rooms), "hosts": len(hosts), "images": len(images), "active_tasks": activeTasks, "active_multicast": s.mcast.ActiveCount()},
		"services":           sysinit.CheckHostServices(s.cfg.TFTPDir, s.mcast.ActiveCount() > 0),
		"disk":               storage.GetDiskUsage(s.cfg.ImagesDir),
		"recent_tasks":       tasks,
		"multicast_sessions": mcasts,
	})
}

func (s *Server) handleListInterfaces(w http.ResponseWriter, r *http.Request) {
	ifaces, err := sysinit.ListInterfaces()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, ifaces)
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := s.store.GetAllSettings()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	delete(settings, "pxe_deploy_pin")
	delete(settings, "update_lock")
	writeJSON(w, http.StatusOK, map[string]any{
		"settings":           settings,
		"multicast_defaults": s.store.GetMulticastDefaults(s.cfg.McastIface),
		"public_url":         s.publicURLForRequest(r),

		"github_repo": s.cfg.GitHubRepo,
	})
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req map[string]string
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	for k, v := range req {
		if k == "public_url" {
			if err := s.setPublicURL(v); err != nil {
				writeError(w, 400, err.Error())
				return
			}
			continue
		}
		switch k {
		case "mcast_interface", "mcast_max_bitrate", "mcast_ttl", "mcast_min_receivers", "mcast_max_wait_sec":
		case "max_active_tasks":
			n, e := strconv.Atoi(v)
			if e != nil || n < 1 || n > 1000 {
				writeError(w, 400, "Invalid active task limit")
				return
			}
		default:
			writeError(w, 400, "Unsupported setting")
			return
		}
		if err := s.store.SetSetting(k, v); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleCheckUpdates(w http.ResponseWriter, r *http.Request) {
	info, err := s.updater.Check()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (s *Server) handleApplyUpdate(w http.ResponseWriter, r *http.Request) {
	s.cfgMu.RLock()
	cfg := *s.cfg
	s.cfgMu.RUnlock()
	info, err := s.updater.Apply(&cfg, s.store)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (s *Server) handleListRooms(w http.ResponseWriter, r *http.Request) {
	rooms, err := s.store.ListRooms()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rooms)
}

func (s *Server) handleCreateRoom(w http.ResponseWriter, r *http.Request) {
	var rm models.Room
	if err := decodeJSON(r, &rm); err != nil || strings.TrimSpace(rm.Name) == "" {
		writeError(w, http.StatusBadRequest, "room name is required")
		return
	}
	created, err := s.store.CreateRoom(&rm)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "room_create", created.Name, created.SubnetCIDR, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateRoom(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid room id")
		return
	}
	var rm models.Room
	if err := decodeJSON(r, &rm); err != nil {
		writeError(w, http.StatusBadRequest, "invalid body")
		return
	}
	updated, err := s.store.UpdateRoom(id, &rm)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteRoom(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid room id")
		return
	}
	if err := s.store.DeleteRoom(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRoomWOL(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid room id")
		return
	}
	room, err := s.store.GetRoom(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "room not found")
		return
	}
	hosts, err := s.store.ListHosts(&id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	sent := 0
	for _, h := range hosts {
		if err := wol.Send(h.PrimaryMAC, room.BroadcastIP); err == nil {
			sent++
		}
	}
	writeJSON(w, http.StatusOK, map[string]int{"woken_hosts": sent, "total_hosts": len(hosts)})
}

func (s *Server) handleRoomMulticast(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid room id")
		return
	}
	room, err := s.store.GetRoom(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "room not found")
		return
	}

	var req struct {
		ImageID      int64  `json:"image_id"`
		Interface    string `json:"interface"`
		Name         string `json:"name"`
		Port         int    `json:"port"`
		McastAddr    string `json:"mcast_addr"`
		MinReceivers int    `json:"min_receivers"`
		MaxWaitSec   int    `json:"max_wait_sec"`
		MaxBitrate   string `json:"max_bitrate"`
		TTL          int    `json:"ttl"`
		WakeHosts    bool   `json:"wake_hosts"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid task request")
		return
	}

	imageID := req.ImageID
	if imageID == 0 && room.DefaultImageID != nil {
		imageID = *room.DefaultImageID
	}
	if imageID == 0 {
		writeError(w, http.StatusBadRequest, "no image_id provided and room has no default image")
		return
	}

	hosts, _ := s.store.ListHosts(&id)
	if req.MinReceivers <= 0 {
		for _, h := range hosts {
			if h.Enabled {
				req.MinReceivers++
			}
		}
	}

	ms, err := s.mcast.StartSession(multicast.StartRequest{
		RoomID:    &id,
		ImageID:   imageID,
		Interface: req.Interface,
		McastAddr: req.McastAddr, Name: req.Name, Port: req.Port, Wake: req.WakeHosts,
		MinReceivers: req.MinReceivers,
		MaxWaitSec:   req.MaxWaitSec,
		MaxBitrate:   req.MaxBitrate,
		TTL:          req.TTL,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	s.store.AddAuditLog(currentUsername(r), "start_multicast", ms.Name, ms.ImageName, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, ms)
}

func (s *Server) handleListHosts(w http.ResponseWriter, r *http.Request) {
	var roomID *int64
	if raw := r.URL.Query().Get("room_id"); raw != "" {
		if id, err := strconv.ParseInt(raw, 10, 64); err == nil {
			roomID = &id
		}
	}
	hosts, err := s.store.ListHosts(roomID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, hosts)
}

func (s *Server) handleCreateHost(w http.ResponseWriter, r *http.Request) {
	var h models.Host
	if err := decodeJSON(r, &h); err != nil || strings.TrimSpace(h.Name) == "" || strings.TrimSpace(h.PrimaryMAC) == "" {
		writeError(w, http.StatusBadRequest, "name and primary_mac are required")
		return
	}
	created, err := s.store.CreateHost(&h)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "host_create", created.Name, created.PrimaryMAC, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateHost(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid host id")
		return
	}
	existing, err := s.store.GetHost(id)
	if err != nil {
		writeError(w, 404, "Host missing")
		return
	}
	h := *existing
	if err := decodeJSON(r, &h); err != nil {
		writeError(w, 400, "Invalid host")
		return
	}
	updated, err := s.store.UpdateHost(id, &h)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteHost(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid host id")
		return
	}
	if err := s.store.DeleteHost(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleHostWOL(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid host id")
		return
	}
	host, err := s.store.GetHost(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "host not found")
		return
	}
	bcast := "255.255.255.255"
	if host.RoomID != nil {
		if rm, err := s.store.GetRoom(*host.RoomID); err == nil && rm.BroadcastIP != "" {
			bcast = rm.BroadcastIP
		}
	}
	if err := wol.Send(host.PrimaryMAC, bcast); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleHostTask(taskType string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := parseIDParam(r, "id")
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid host id")
			return
		}
		host, err := s.store.GetHost(id)
		if err != nil {
			writeError(w, http.StatusNotFound, "host not found")
			return
		}
		var req struct {
			ImageID int64 `json:"image_id"`
			Wake    bool  `json:"wake"`
		}
		if err := decodeJSON(r, &req); err != nil {
			writeError(w, http.StatusBadRequest, "Invalid task request")
			return
		}

		imageID := req.ImageID
		if imageID == 0 && host.ImageID != nil {
			imageID = *host.ImageID
		}
		if imageID == 0 && host.RoomID != nil {
			if rm, err := s.store.GetRoom(*host.RoomID); err == nil && rm.DefaultImageID != nil {
				imageID = *rm.DefaultImageID
			}
		}
		if imageID == 0 {
			writeError(w, http.StatusBadRequest, "image_id is required")
			return
		}
		img, err := s.store.GetImage(imageID)
		if err != nil {
			writeError(w, http.StatusNotFound, "image not found")
			return
		}
		if taskType == "capture" && img.IsProtected {
			writeError(w, http.StatusForbidden, "image is protected and cannot be overwritten")
			return
		}

		task, err := s.store.CreateTask(taskType, host.ID, host.RoomID, imageID, nil)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		s.hub.Broadcast("task_update", task)

		if req.Wake {
			bcast := "255.255.255.255"
			if host.RoomID != nil {
				if rm, err := s.store.GetRoom(*host.RoomID); err == nil && rm.BroadcastIP != "" {
					bcast = rm.BroadcastIP
				}
			}
			_ = wol.Send(host.PrimaryMAC, bcast)
		}
		writeJSON(w, http.StatusCreated, task)
	}
}

func (s *Server) handleListImages(w http.ResponseWriter, r *http.Request) {
	images, err := s.store.ListImages()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, images)
}

func (s *Server) handleCreateImage(w http.ResponseWriter, r *http.Request) {
	var img models.Image
	if err := decodeJSON(r, &img); err != nil || strings.TrimSpace(img.Name) == "" {
		writeError(w, http.StatusBadRequest, "image name is required")
		return
	}
	if _, err := s.storage.Volume(img.Volume); err != nil {
		writeError(w, 400, err.Error())
		return
	}
	created, err := s.store.CreateImage(&img)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "image_create", created.Name, created.Slug, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateImage(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid image id")
		return
	}
	var img models.Image
	if err := decodeJSON(r, &img); err != nil {
		writeError(w, http.StatusBadRequest, "invalid body")
		return
	}
	updated, err := s.store.UpdateImage(id, &img)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteImage(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid image id")
		return
	}
	img, err := s.store.GetImage(id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "image not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if img.IsProtected {
		writeError(w, http.StatusForbidden, "image is protected; disable protection before deleting")
		return
	}

	if err := s.store.DeleteImage(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "image_delete", img.Name, img.Slug, r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListTasks(w http.ResponseWriter, r *http.Request) {
	tasks, err := s.store.ListTasks(100)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, tasks)
}

func (s *Server) handleCancelTask(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid task id")
		return
	}
	if err := s.store.CancelTask(id); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusConflict, "This task is no longer open.")
		return
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if task, err := s.store.GetTask(id); err == nil {
		s.hub.Broadcast("task_update", task)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListMulticast(w http.ResponseWriter, r *http.Request) {
	sessions, err := s.store.ListMulticastSessions(50)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, sessions)
}

func (s *Server) handleStartMulticast(w http.ResponseWriter, r *http.Request) {
	var req multicast.StartRequest
	if err := decodeJSON(r, &req); err != nil || req.ImageID == 0 {
		writeError(w, http.StatusBadRequest, "image_id is required")
		return
	}
	ms, err := s.mcast.StartSession(req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "start_multicast", ms.Name, ms.ImageName, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, ms)
}

func (s *Server) handleCancelMulticast(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if err := s.mcast.CancelSession(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) setPublicURL(v string) error {
	s.cfgMu.Lock()
	defer s.cfgMu.Unlock()
	cfg := *s.cfg
	cfg.PublicURL = strings.TrimRight(v, "/")
	if err := cfg.WriteChain(); err != nil {
		return err
	}
	if err := cfg.Save(true); err != nil {
		_ = s.cfg.WriteChain()
		return err
	}
	s.cfg.PublicURL = cfg.PublicURL
	return nil
}
