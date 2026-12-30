package db

import (
	"database/sql"
	"strconv"
	"time"

	"github.com/mist-project/mist/internal/models"
)

func (s *Store) ListUsers() ([]models.User, error) {
	rows, err := s.db.Query(`SELECT id, username, role, created_at, updated_at FROM users ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []models.User
	for rows.Next() {
		var u models.User
		if err := rows.Scan(&u.ID, &u.Username, &u.Role, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func (s *Store) DeleteUser(id int64) error {
	_, err := s.db.Exec(`DELETE FROM users WHERE id = ?`, id)
	return err
}

func (s *Store) GetPXESettings() models.PXESettings {
	// Read a single snapshot so a concurrent save cannot mix two menu versions.
	settings, err := s.GetAllSettings()
	if err != nil {
		return models.PXESettings{RegistrationMode: "disabled"}
	}
	get := func(key, fallback string) string {
		if v, ok := settings[key]; ok {
			return v
		}
		return fallback
	}
	timeout, _ := strconv.Atoi(get("pxe_timeout_sec", "5"))
	if timeout <= 0 {
		timeout = 5
	}
	return models.PXESettings{
		RegistrationMode: get("registration_mode", "all"),
		DualBoot:         get("dual_boot", "windows"),
		Extended:         get("pxe_extended", "false") == "true",
		Order:            get("pxe_order", ""),
		MenuTitle:        get("pxe_menu_title", "Mist Project Boot Console"),
		TimeoutSec:       timeout,
		DefaultItem:      get("pxe_default_item", "local"),
		Theme:            get("pxe_theme", "midnight"),
		DeployPIN:        get("pxe_deploy_pin", ""),
		KernelArgs:       get("pxe_kernel_args", ""),
		ShowQuickImage:   get("pxe_show_quick_image", "true") == "true",
		ShowCapture:      get("pxe_show_capture", "false") == "true",
		ShowMulticast:    get("pxe_show_multicast", "true") == "true",
		ShowDiag:         get("pxe_show_diag", "true") == "true",
		UseBackground:    get("pxe_use_background", "true") == "true",
	}
}

func (s *Store) ListSnapins() ([]models.Snapin, error) {
	rows, err := s.db.Query(`
		SELECT id, name, description, run_with, run_with_args, command, timeout_sec, enabled, created_at, updated_at
		FROM snapins ORDER BY name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []models.Snapin
	for rows.Next() {
		var sn models.Snapin
		var enabled int
		if err := rows.Scan(&sn.ID, &sn.Name, &sn.Description, &sn.RunWith, &sn.RunWithArgs, &sn.Command, &sn.TimeoutSec, &enabled, &sn.CreatedAt, &sn.UpdatedAt); err != nil {
			return nil, err
		}
		sn.Enabled = enabled == 1
		out = append(out, sn)
	}
	return out, rows.Err()
}

func (s *Store) CreateSnapin(sn *models.Snapin) (*models.Snapin, error) {
	if sn.TimeoutSec <= 0 {
		sn.TimeoutSec = 300
	}
	res, err := s.db.Exec(`
		INSERT INTO snapins (name, description, run_with, run_with_args, command, timeout_sec, enabled)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, sn.Name, sn.Description, sn.RunWith, sn.RunWithArgs, sn.Command, sn.TimeoutSec, boolToInt(sn.Enabled))
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return s.GetSnapin(id)
}

func (s *Store) GetSnapin(id int64) (*models.Snapin, error) {
	var sn models.Snapin
	var enabled int
	err := s.db.QueryRow(`
		SELECT id, name, description, run_with, run_with_args, command, timeout_sec, enabled, created_at, updated_at
		FROM snapins WHERE id = ?
	`, id).Scan(&sn.ID, &sn.Name, &sn.Description, &sn.RunWith, &sn.RunWithArgs, &sn.Command, &sn.TimeoutSec, &enabled, &sn.CreatedAt, &sn.UpdatedAt)
	if err != nil {
		return nil, err
	}
	sn.Enabled = enabled == 1
	return &sn, nil
}

func (s *Store) UpdateSnapin(id int64, sn *models.Snapin) (*models.Snapin, error) {
	_, err := s.db.Exec(`
		UPDATE snapins SET name = ?, description = ?, run_with = ?, run_with_args = ?, command = ?, timeout_sec = ?, enabled = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, sn.Name, sn.Description, sn.RunWith, sn.RunWithArgs, sn.Command, sn.TimeoutSec, boolToInt(sn.Enabled), id)
	if err != nil {
		return nil, err
	}
	return s.GetSnapin(id)
}

func (s *Store) DeleteSnapin(id int64) error {
	_, err := s.db.Exec(`DELETE FROM snapins WHERE id = ?`, id)
	return err
}

func (s *Store) ListScheduledTasks() ([]models.ScheduledTask, error) {
	rows, err := s.db.Query(`
		SELECT st.id, st.name, st.action, st.target_type, st.target_id,
		       CASE WHEN st.target_type = 'room' THEN COALESCE(r.name, '') ELSE COALESCE(h.name, '') END,
		       st.image_id, COALESCE(i.name, ''), st.schedule_type, st.run_at, st.cron_expr,
		       st.wake_hosts, st.enabled, st.last_run_at, st.created_at
		FROM scheduled_tasks st
		LEFT JOIN rooms r ON st.target_type = 'room' AND r.id = st.target_id
		LEFT JOIN hosts h ON st.target_type = 'host' AND h.id = st.target_id
		LEFT JOIN images i ON i.id = st.image_id
		ORDER BY st.created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []models.ScheduledTask
	for rows.Next() {
		var st models.ScheduledTask
		var imageID sql.NullInt64
		var runAt, lastRun sql.NullTime
		var wake, enabled int
		if err := rows.Scan(
			&st.ID, &st.Name, &st.Action, &st.TargetType, &st.TargetID, &st.TargetName,
			&imageID, &st.ImageName, &st.ScheduleType, &runAt, &st.CronExpr,
			&wake, &enabled, &lastRun, &st.CreatedAt,
		); err != nil {
			return nil, err
		}
		if imageID.Valid {
			v := imageID.Int64
			st.ImageID = &v
		}
		if runAt.Valid {
			t := runAt.Time
			st.RunAt = &t
		}
		if lastRun.Valid {
			t := lastRun.Time
			st.LastRunAt = &t
		}
		st.WakeHosts = wake == 1
		st.Enabled = enabled == 1
		out = append(out, st)
	}
	return out, rows.Err()
}

func (s *Store) CreateScheduledTask(st *models.ScheduledTask) (*models.ScheduledTask, error) {
	res, err := s.db.Exec(`
		INSERT INTO scheduled_tasks (name, action, target_type, target_id, image_id, schedule_type, run_at, cron_expr, wake_hosts, enabled)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, st.Name, st.Action, st.TargetType, st.TargetID, st.ImageID, st.ScheduleType, st.RunAt, st.CronExpr, boolToInt(st.WakeHosts), 1)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	items, err := s.ListScheduledTasks()
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		if item.ID == id {
			return &item, nil
		}
	}
	return st, nil
}

func (s *Store) MarkScheduledTaskRun(id int64, disable bool) error {
	if disable {
		_, err := s.db.Exec(`UPDATE scheduled_tasks SET last_run_at = CURRENT_TIMESTAMP, enabled = 0 WHERE id = ?`, id)
		return err
	}
	_, err := s.db.Exec(`UPDATE scheduled_tasks SET last_run_at = CURRENT_TIMESTAMP WHERE id = ?`, id)
	return err
}

func (s *Store) ToggleScheduledTask(id int64, enabled bool) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if enabled {
		var kind string
		var runAt, lastRun sql.NullTime
		if err := tx.QueryRow("SELECT schedule_type,run_at,last_run_at FROM scheduled_tasks WHERE id=?", id).Scan(&kind, &runAt, &lastRun); err != nil {
			return err
		}
		if kind == "once" && (lastRun.Valid || !runAt.Valid || !runAt.Time.After(time.Now())) {
			return sql.ErrNoRows
		}
	}
	res, err := tx.Exec(`UPDATE scheduled_tasks SET enabled = ? WHERE id = ?`, boolToInt(enabled), id)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return sql.ErrNoRows
	}
	return tx.Commit()
}

func (s *Store) DeleteScheduledTask(id int64) error {
	_, err := s.db.Exec(`DELETE FROM scheduled_tasks WHERE id = ?`, id)
	return err
}

func (s *Store) AddAuditLog(username, action, target, detail, ip string) {
	if username == "" {
		username = "system"
	}
	_, _ = s.db.Exec(
		`INSERT INTO audit_logs (username, action, target, detail, ip_address) VALUES (?, ?, ?, ?, ?)`,
		username, action, target, detail, ip,
	)
}

func (s *Store) ListAuditLogs(limit int) ([]models.AuditLog, error) {
	if limit <= 0 {
		limit = 200
	}
	rows, err := s.db.Query(`
		SELECT id, username, action, target, detail, ip_address, created_at
		FROM audit_logs ORDER BY id DESC LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []models.AuditLog
	for rows.Next() {
		var a models.AuditLog
		if err := rows.Scan(&a.ID, &a.Username, &a.Action, &a.Target, &a.Detail, &a.IPAddress, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) ClearPendingTasksForRoom(roomID int64) error {
	_, err := s.db.Exec(`
		UPDATE tasks SET status = 'cancelled', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE room_id = ? AND status IN ('pending', 'active')
	`, roomID)
	return err
}

func (s *Store) ClearCompletedTasks() error {
	_, err := s.db.Exec(`DELETE FROM tasks WHERE status IN ('completed', 'failed', 'cancelled')`)
	return err
}

func (s *Store) GetHostSnapinIDs(hostID int64) ([]int64, error) {
	rows, err := s.db.Query(`SELECT snapin_id FROM host_snapins WHERE host_id = ? ORDER BY snapin_id`, hostID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Store) SetHostSnapinIDs(hostID int64, snapinIDs []int64) error {
	if _, err := s.db.Exec(`DELETE FROM host_snapins WHERE host_id = ?`, hostID); err != nil {
		return err
	}
	for _, sid := range snapinIDs {
		if _, err := s.db.Exec(`INSERT OR IGNORE INTO host_snapins (host_id, snapin_id) VALUES (?, ?)`, hostID, sid); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) MoveHostsToRoom(hostIDs []int64, roomID *int64) error {
	for _, hid := range hostIDs {
		if _, err := s.db.Exec(`UPDATE hosts SET room_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, roomID, hid); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) ListActiveMulticastSessions() ([]models.MulticastSession, error) {
	rows, err := s.db.Query(`
		SELECT m.id, m.room_id, COALESCE(r.name, ''), m.image_id, COALESCE(i.name, ''),
		       m.status, m.interface_name, m.mcast_addr, m.port, m.min_receivers, m.max_wait_sec,
		       m.max_bitrate, m.ttl, m.connected_clients, m.current_partition, m.total_partitions,
		       m.progress_percent, m.speed_bps, m.pid, m.error_message, m.started_at, m.finished_at, m.created_at,m.name,m.bytes_sent,m.bytes_total,m.average_bps,m.retransmissions
		FROM multicast_sessions m
		LEFT JOIN rooms r ON r.id = m.room_id
		LEFT JOIN images i ON i.id = m.image_id
		WHERE m.status IN ('waiting', 'running')
		ORDER BY m.created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []models.MulticastSession
	for rows.Next() {
		ms, err := scanMulticast(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *ms)
	}
	return out, rows.Err()
}
