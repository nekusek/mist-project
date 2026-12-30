package api

import (
	"bytes"
	"database/sql"
	"encoding/csv"
	"fmt"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/ipxe"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/scheduler"
	"github.com/mist-project/mist/internal/wol"
)

func (s *Server) handleBandwidth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.hub.BandwidthHistory())
}

func (s *Server) handleGetPXESettings(w http.ResponseWriter, r *http.Request) {
	pxe := s.store.GetPXESettings()
	if pxe.DeployPIN != "" {
		pxe.DeployPIN = "********"
	}
	_, customErr := os.Stat(filepath.Join(s.cfg.DataDir, "pxe-bg.png"))
	writeJSON(w, http.StatusOK, map[string]any{
		"pxe":               pxe,
		"custom_background": customErr == nil,
	})
}

func (s *Server) handleUpdatePXESettings(w http.ResponseWriter, r *http.Request) {
	var pxe models.PXESettings
	if err := decodeJSON(r, &pxe); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if pxe.TimeoutSec <= 0 {
		pxe.TimeoutSec = 5
	}
	pairs := map[string]string{
		"pxe_extended":     strconv.FormatBool(pxe.Extended),
		"pxe_order":        pxe.Order,
		"pxe_menu_title":   pxe.MenuTitle,
		"pxe_timeout_sec":  strconv.Itoa(pxe.TimeoutSec),
		"pxe_default_item": pxe.DefaultItem,
		"pxe_theme":        pxe.Theme,

		"pxe_kernel_args":      pxe.KernelArgs,
		"pxe_show_quick_image": strconv.FormatBool(pxe.ShowQuickImage),
		"pxe_show_capture":     strconv.FormatBool(pxe.ShowCapture),
		"pxe_show_multicast":   strconv.FormatBool(pxe.ShowMulticast),
		"pxe_show_diag":        strconv.FormatBool(pxe.ShowDiag),
		"pxe_use_background":   strconv.FormatBool(pxe.UseBackground),
	}
	if !ipxe.ValidSettings(pxe) {
		writeError(w, 400, "Invalid default, title, timeout or kernel arguments")
		return
	}
	if pxe.DeployPIN == "" {
		pairs["pxe_deploy_pin"] = ""
	} else if pxe.DeployPIN != "********" {
		if len(pxe.DeployPIN) < 10 || len(pxe.DeployPIN) > 72 || strings.IndexFunc(pxe.DeployPIN, func(r rune) bool { return r < 33 || r > 126 }) >= 0 {
			writeError(w, 400, "PXE password must contain 10 to 72 printable ASCII characters without spaces")
			return
		}
		hash, err := HashPassword(pxe.DeployPIN)
		if err != nil {
			writeError(w, 400, "Invalid PXE password")
			return
		}
		pairs["pxe_deploy_pin"] = hash
		pxe.DeployPIN = "********"
	}
	if err := s.store.SetSettings(pairs); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "pxe_settings_update", "pxe_menu", pxe.MenuTitle, r.RemoteAddr)
	writeJSON(w, http.StatusOK, pxe)
}

func (s *Server) handlePXEPreview(w http.ResponseWriter, r *http.Request) {
	script := ipxe.RenderScript(ipxe.BootContext{
		ServerURL: s.publicURLForRequest(r),

		// Match the console's dual-boot example, including the preferred loader.
		Host: &models.Host{
			Name: "Preview host", Enabled: true, BootMode: "uefi", Arch: "x86_64",
			Disks: []models.Disk{{EFI: &models.EFILoaders{Windows: true, Shim: true}}},
		},
		MAC: "aa:bb:cc:dd:ee:ff",
		PXE: s.store.GetPXESettings(),
	})
	writeJSON(w, http.StatusOK, map[string]string{"script": script})
}

func (s *Server) handleIPXEBGUpload(w http.ResponseWriter, r *http.Request) {
	defer r.Body.Close()
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
	if err != nil || len(data) < 8 || !bytes.HasPrefix(data, []byte{0x89, 'P', 'N', 'G'}) {
		writeError(w, http.StatusBadRequest, "valid PNG image up to 4MB required")
		return
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width > 4096 || cfg.Height > 2160 {
		writeError(w, 400, "Maximum PNG size is 4096 x 2160")
		return
	}
	if _, err := png.Decode(bytes.NewReader(data)); err != nil {
		writeError(w, 400, "Invalid PNG")
		return
	}
	if err := os.MkdirAll(s.cfg.DataDir, 0o750); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	dst := filepath.Join(s.cfg.DataDir, "pxe-bg.png")
	if err := os.WriteFile(dst, data, 0o644); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "pxe_bg_upload", "pxe-bg.png", fmt.Sprintf("%d bytes", len(data)), r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleIPXEBGDelete(w http.ResponseWriter, r *http.Request) {
	_ = os.Remove(filepath.Join(s.cfg.DataDir, "pxe-bg.png"))
	s.store.AddAuditLog(currentUsername(r), "pxe_bg_delete", "pxe-bg.png", "reverted to generated theme", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRoomDeployAll(w http.ResponseWriter, r *http.Request) {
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
		ImageID   int64 `json:"image_id"`
		WakeHosts bool  `json:"wake_hosts"`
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
		writeError(w, http.StatusBadRequest, "image_id required")
		return
	}
	img, err := s.store.GetImage(imageID)
	if err != nil || !img.IsEnabled || img.CapturedAt == nil {
		writeError(w, http.StatusConflict, "Select an enabled, captured image")
		return
	}
	hosts, err := s.store.ListHosts(&id)
	if err != nil {
		writeError(w, 500, err.Error())
		return
	}
	queued := 0
	for _, h := range hosts {
		if !h.Enabled {
			continue
		}
		if t, err := s.store.CreateTask("deploy", h.ID, &id, imageID, nil); err == nil {
			queued++
			s.hub.Broadcast("task_update", t)
			if req.WakeHosts {
				_ = wol.Send(h.PrimaryMAC, s.store.WakeAddress(room.BroadcastIP))
			}
		}
	}
	s.store.AddAuditLog(currentUsername(r), "room_deploy_unicast", room.Name, fmt.Sprintf("queued %d hosts", queued), r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]int{"queued": queued, "total": len(hosts)})
}

func (s *Server) handleRoomAssignImage(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid room id")
		return
	}
	var req struct {
		ImageID int64 `json:"image_id"`
	}
	if err := decodeJSON(r, &req); err != nil || req.ImageID == 0 {
		writeError(w, http.StatusBadRequest, "image_id required")
		return
	}
	if err := s.store.BatchAssignRoomImage(id, req.ImageID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "room_assign_image", fmt.Sprintf("room:%d", id), fmt.Sprintf("image:%d", req.ImageID), r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRoomClearTasks(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid room id")
		return
	}
	if err := s.store.ClearPendingTasksForRoom(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "room_clear_tasks", fmt.Sprintf("room:%d", id), "", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func csvField(value string) string {
	trimmed := strings.TrimSpace(value)
	if len(trimmed) > 0 && strings.ContainsAny(trimmed[:1], "=+-@") {
		return "'" + value
	}
	return value
}
func (s *Server) handleExportHostsCSV(w http.ResponseWriter, r *http.Request) {
	hosts, err := s.store.ListHosts(nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/csv")
	w.Header().Set("Content-Disposition", `attachment; filename="mist-hosts.csv"`)
	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"name", "mac", "ip_address", "boot_mode", "asset_tag", "notes"})
	for _, h := range hosts {
		row := []string{h.Name, h.PrimaryMAC, h.IPAddress, h.BootMode, h.AssetTag, h.Notes}
		for i, v := range row {
			row[i] = csvField(v)
		}
		_ = cw.Write(row)
	}
	cw.Flush()
}

func (s *Server) handleImportHostsCSV(w http.ResponseWriter, r *http.Request) {
	var req struct {
		CSV    string `json:"csv"`
		RoomID *int64 `json:"room_id"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.CSV) == "" {
		writeError(w, http.StatusBadRequest, "csv content is required")
		return
	}

	rooms, _ := s.store.ListRooms()
	roomByName := map[string]int64{}
	for _, rm := range rooms {
		roomByName[strings.ToLower(rm.Name)] = rm.ID
	}

	cr := csv.NewReader(strings.NewReader(req.CSV))
	cr.FieldsPerRecord = -1
	rows, err := cr.ReadAll()
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid csv: "+err.Error())
		return
	}

	// New exports omit the legacy group column. Keep older CSVs importable.
	withoutRoom := len(rows) > 0 && len(rows[0]) > 2 && strings.EqualFold(strings.TrimSpace(rows[0][2]), "ip_address")
	imported := 0
	for idx, rec := range rows {
		if len(rec) < 2 {
			continue
		}
		name := strings.TrimSpace(rec[0])
		mac := db.NormalizeMAC(rec[1])
		if idx == 0 && (strings.EqualFold(name, "name") || strings.EqualFold(name, "hostname")) {
			continue
		}
		if name == "" || mac == "" {
			continue
		}
		if withoutRoom {
			rec = append([]string{rec[0], rec[1], ""}, rec[2:]...)
		}
		rid := req.RoomID
		if len(rec) >= 3 && strings.TrimSpace(rec[2]) != "" {
			if found, ok := roomByName[strings.ToLower(strings.TrimSpace(rec[2]))]; ok {
				rid = &found
			}
		}
		var address, mode string
		if len(rec) >= 4 {
			address = strings.TrimSpace(rec[3])
		}
		if len(rec) >= 5 {
			mode = strings.TrimSpace(rec[4])
		}
		var assetTag, notes string
		if len(rec) >= 6 {
			assetTag = strings.TrimSpace(rec[5])
		}
		if len(rec) >= 7 {
			notes = strings.TrimSpace(rec[6])
		}
		if _, err := s.store.CreateHost(&models.Host{
			Name:       name,
			PrimaryMAC: mac, IPAddress: address, BootMode: mode,
			RoomID:          rid,
			AssetTag:        assetTag,
			Notes:           notes,
			Enabled:         true,
			HostnameChanger: true,
		}); err == nil {
			imported++
		}
	}
	s.store.AddAuditLog(currentUsername(r), "hosts_csv_import", "hosts", fmt.Sprintf("imported %d hosts", imported), r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]int{"imported": imported})
}

func (s *Server) handleListSnapins(w http.ResponseWriter, r *http.Request) {
	items, err := s.store.ListSnapins()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (s *Server) handleCreateSnapin(w http.ResponseWriter, r *http.Request) {
	var sn models.Snapin
	if err := decodeJSON(r, &sn); err != nil || strings.TrimSpace(sn.Name) == "" {
		writeError(w, http.StatusBadRequest, "snapin name is required")
		return
	}
	sn.Enabled = true
	created, err := s.store.CreateSnapin(&sn)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "snapin_create", created.Name, "", r.RemoteAddr)
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateSnapin(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid snapin id")
		return
	}
	var sn models.Snapin
	if err := decodeJSON(r, &sn); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	updated, err := s.store.UpdateSnapin(id, &sn)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteSnapin(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid snapin id")
		return
	}
	if err := s.store.DeleteSnapin(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListSchedules(w http.ResponseWriter, r *http.Request) {
	items, err := s.store.ListScheduledTasks()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (s *Server) handleCreateSchedule(w http.ResponseWriter, r *http.Request) {
	var st models.ScheduledTask
	if err := decodeJSON(r, &st); err != nil || strings.TrimSpace(st.Name) == "" {
		writeError(w, http.StatusBadRequest, "schedule name is required")
		return
	}
	if (st.TargetType == "all" && st.TargetID != 0) ||
		(st.TargetType != "all" && st.TargetType != "room" && st.TargetType != "host") ||
		(st.TargetType == "host" && st.Action == "multicast_deploy") ||
		(st.Action != "wol" && st.Action != "deploy" && st.Action != "multicast_deploy") {
		writeError(w, 400, "Invalid schedule action or target")
		return
	}
	switch st.ScheduleType {
	case "once":
		if st.RunAt == nil || !st.RunAt.After(time.Now()) {
			writeError(w, 400, "Choose a future date and time")
			return
		}
		st.CronExpr = ""
	case "recurring":
		if !scheduler.ValidCron(st.CronExpr) {
			writeError(w, 400, "Invalid cron expression")
			return
		}
		st.RunAt = nil
	default:
		writeError(w, 400, "Invalid schedule type")
		return
	}
	switch st.TargetType {
	case "host":
		host, err := s.store.GetHost(st.TargetID)
		if err != nil || !host.Enabled {
			writeError(w, 400, "Select an enabled host")
			return
		}
	case "room":
		room, err := s.store.GetRoom(st.TargetID)
		if err != nil {
			writeError(w, 400, "Group not found")
			return
		}
		if st.ImageID == nil {
			st.ImageID = room.DefaultImageID
		}
	}
	if st.Action == "wol" {
		st.ImageID = nil
	} else {
		if st.ImageID == nil {
			writeError(w, 400, "Select an image")
			return
		}
		img, e := s.store.GetImage(*st.ImageID)
		if e != nil || !img.IsEnabled || img.CapturedAt == nil {
			writeError(w, 400, "Select an enabled, captured image")
			return
		}
	}
	created, err := s.store.CreateScheduledTask(&st)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "schedule_create", created.Name, created.Action, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleToggleSchedule(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid schedule id")
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := s.store.ToggleScheduledTask(id, req.Enabled); err != nil {
		if err == sql.ErrNoRows {
			writeError(w, http.StatusConflict, "Schedule expired, completed or missing")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteSchedule(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid schedule id")
		return
	}
	if err := s.store.DeleteScheduledTask(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListAuditLogs(w http.ResponseWriter, r *http.Request) {
	logs, err := s.store.ListAuditLogs(200)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, logs)
}

func (s *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.store.ListUsers()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, users)
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Username) == "" || len(req.Password) < 8 || len(req.Password) > 72 {
		writeError(w, http.StatusBadRequest, "username and password (8–72 bytes) required")
		return
	}
	if req.Role == "" {
		req.Role = "admin"
	}
	if req.Role != "admin" && req.Role != "viewer" {
		writeError(w, 400, "Invalid role")
		return
	}
	hash, err := HashPassword(req.Password)
	if err != nil {
		writeError(w, 400, "invalid password")
		return
	}
	created, err := s.store.CreateUser(strings.TrimSpace(req.Username), hash, req.Role)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "user_create", created.Username, created.Role, r.RemoteAddr)
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleChangeUserPassword(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.Password) < 8 || len(req.Password) > 72 {
		writeError(w, http.StatusBadRequest, "password must be 8–72 bytes")
		return
	}
	u, err := s.store.GetUserByID(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	hash, err := HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := s.store.UpdateUserPassword(u.Username, hash); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "user_password_reset", u.Username, "", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDeleteUser(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	users, _ := s.store.ListUsers()
	if len(users) <= 1 {
		writeError(w, http.StatusBadRequest, "cannot delete the last admin account")
		return
	}
	if err := s.store.DeleteUser(id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "user_delete", fmt.Sprintf("id:%d", id), "", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleClearCompletedTasks(w http.ResponseWriter, r *http.Request) {
	if err := s.store.ClearCompletedTasks(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "tasks_clear_completed", "tasks", "", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleGetHostSnapins(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid host id")
		return
	}
	ids, err := s.store.GetHostSnapinIDs(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string][]int64{"snapin_ids": ids})
}

func (s *Server) handleSetHostSnapins(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid host id")
		return
	}
	var req struct {
		SnapinIDs []int64 `json:"snapin_ids"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := s.store.SetHostSnapinIDs(id, req.SnapinIDs); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleBatchHosts(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action  string  `json:"action"`
		HostIDs []int64 `json:"host_ids"`
		RoomID  *int64  `json:"room_id"`
		ImageID int64   `json:"image_id"`
		Wake    bool    `json:"wake"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.HostIDs) == 0 {
		writeError(w, http.StatusBadRequest, "action and host_ids required")
		return
	}

	affected := 0
	switch req.Action {
	case "wol":
		for _, hid := range req.HostIDs {
			h, err := s.store.GetHost(hid)
			if err != nil {
				continue
			}
			bcast := "255.255.255.255"
			if h.RoomID != nil {
				if rm, err := s.store.GetRoom(*h.RoomID); err == nil && rm.BroadcastIP != "" {
					bcast = rm.BroadcastIP
				}
			}
			if wol.Send(h.PrimaryMAC, s.store.WakeAddress(bcast)) == nil {
				affected++
			}
		}
	case "deploy":
		image, err := s.store.GetImage(req.ImageID)
		if err != nil || !image.IsEnabled || image.CapturedAt == nil {
			writeError(w, 409, "Select a captured image")
			return
		}
		seen := make(map[int64]bool)
		for _, hid := range req.HostIDs {
			h, err := s.store.GetHost(hid)
			if err != nil || !h.Enabled || seen[hid] {
				continue
			}
			seen[hid] = true
			if t, err := s.store.CreateTask("deploy", h.ID, h.RoomID, req.ImageID, nil); err == nil {
				affected++
				s.hub.Broadcast("task_update", t)
				if req.Wake {
					bcast := "255.255.255.255"
					if h.RoomID != nil {
						if rm, err := s.store.GetRoom(*h.RoomID); err == nil && rm.BroadcastIP != "" {
							bcast = rm.BroadcastIP
						}
					}
					_ = wol.Send(h.PrimaryMAC, s.store.WakeAddress(bcast))
				}
			}
		}
	case "move_room":
		if err := s.store.MoveHostsToRoom(req.HostIDs, req.RoomID); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		affected = len(req.HostIDs)
	case "delete":
		for _, hid := range req.HostIDs {
			if s.store.DeleteHost(hid) == nil {
				affected++
			}
		}
	default:
		writeError(w, http.StatusBadRequest, "unsupported batch action")
		return
	}

	s.store.AddAuditLog(currentUsername(r), "hosts_batch_"+req.Action, fmt.Sprintf("%d hosts", affected), "", r.RemoteAddr)
	writeJSON(w, http.StatusOK, map[string]int{"affected": affected})
}

func (s *Server) handleAttachVolume(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name string `json:"name"`
		Path string `json:"path"`
	}
	if decodeJSON(r, &req) != nil {
		writeError(w, 400, "Invalid storage request")
		return
	}
	name := strings.TrimSpace(req.Name)
	path := strings.TrimRight(strings.TrimSpace(req.Path), "/")
	allowed := false
	for _, base := range []string{"/mnt", "/srv", "/media", filepath.Join(s.cfg.DataDir, "storage")} {
		if strings.HasPrefix(path, base+"/") && filepath.Clean(path) == path {
			allowed = true
			break
		}
	}
	if !allowed {
		writeError(w, 400, "Choose a dedicated directory under /mnt, /srv or /media")
		return
	}
	s.cfgMu.Lock()
	err := s.storage.Attach(name, path, s.cfg.AddStoragePath)
	s.cfgMu.Unlock()
	if err != nil {
		writeError(w, 409, err.Error())
		return
	}
	s.store.AddAuditLog(currentUsername(r), "storage_attach", name, path, r.RemoteAddr)
	writeJSON(w, 201, s.storage.Usage())
}
