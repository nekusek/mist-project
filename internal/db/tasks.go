package db

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"

	"github.com/mist-project/mist/internal/models"
)

func generateToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *Store) CreateTask(taskType string, hostID int64, roomID *int64, imageID int64, mcastSessionID *int64) (*models.Task, error) {
	if taskType != "deploy" && taskType != "capture" && taskType != "multicast_deploy" {
		return nil, sql.ErrNoRows
	}
	token := generateToken()
	res, err := s.db.Exec(`
		INSERT INTO tasks (type, host_id, room_id, image_id, multicast_session_id, status, token)
		VALUES (?, ?, ?, ?, ?, 'pending', ?)
	`, taskType, hostID, roomID, imageID, mcastSessionID, token)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return s.GetTask(id)
}

func (s *Store) GetTask(id int64) (*models.Task, error) {
	row := s.db.QueryRow(`
		SELECT t.id, t.type, t.host_id, COALESCE(h.name, ''), COALESCE(h.primary_mac, ''),
		       t.room_id, t.image_id, COALESCE(i.name, ''), t.multicast_session_id,
		       t.status, t.progress_percent, t.speed_bps, t.bytes_transferred, t.bytes_total,
		       t.eta_seconds, t.active_nic, t.active_mac, t.token, t.error_message,
		       t.started_at, t.finished_at, t.created_at, t.updated_at,t.ready_partition,t.link_speed_mbps,t.disk_id
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		WHERE t.id = ?
	`, id)
	return scanTask(row)
}

func (s *Store) GetTaskByToken(token string) (*models.Task, error) {
	row := s.db.QueryRow(`
		SELECT t.id, t.type, t.host_id, COALESCE(h.name, ''), COALESCE(h.primary_mac, ''),
		       t.room_id, t.image_id, COALESCE(i.name, ''), t.multicast_session_id,
		       t.status, t.progress_percent, t.speed_bps, t.bytes_transferred, t.bytes_total,
		       t.eta_seconds, t.active_nic, t.active_mac, t.token, t.error_message,
		       t.started_at, t.finished_at, t.created_at, t.updated_at,t.ready_partition,t.link_speed_mbps,t.disk_id
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		WHERE t.token = ? AND t.status='active' AND t.updated_at >= datetime('now','-15 minutes')
	`, token)
	return scanTask(row)
}

func (s *Store) GetPendingTaskForHost(hostID int64) (*models.Task, error) {
	row := s.db.QueryRow(`
		SELECT t.id, t.type, t.host_id, COALESCE(h.name, ''), COALESCE(h.primary_mac, ''),
		       t.room_id, t.image_id, COALESCE(i.name, ''), t.multicast_session_id,
		       t.status, t.progress_percent, t.speed_bps, t.bytes_transferred, t.bytes_total,
		       t.eta_seconds, t.active_nic, t.active_mac, t.token, t.error_message,
		       t.started_at, t.finished_at, t.created_at, t.updated_at,t.ready_partition,t.link_speed_mbps,t.disk_id
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		WHERE t.host_id = ? AND t.status IN ('pending', 'active')
		ORDER BY t.id ASC LIMIT 1
	`, hostID)
	return scanTask(row)
}

func (s *Store) ListTasks(limit int) ([]models.Task, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.db.Query(`
		SELECT t.id, t.type, t.host_id, COALESCE(h.name, ''), COALESCE(h.primary_mac, ''),
		       t.room_id, t.image_id, COALESCE(i.name, ''), t.multicast_session_id,
		       t.status, t.progress_percent, t.speed_bps, t.bytes_transferred, t.bytes_total,
		       t.eta_seconds, t.active_nic, t.active_mac, t.token, t.error_message,
		       t.started_at, t.finished_at, t.created_at, t.updated_at,t.ready_partition,t.link_speed_mbps,t.disk_id
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		WHERE t.status IN ('active','pending') OR t.id IN (SELECT id FROM tasks ORDER BY id DESC LIMIT ?) ORDER BY t.id DESC
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tasks []models.Task
	for rows.Next() {
		t, err := scanTask(rows)
		if err != nil {
			return nil, err
		}
		tasks = append(tasks, *t)
	}
	return tasks, rows.Err()
}

func (s *Store) UpdateTaskProgress(id int64, status string, pct float64, speed, transferred, total, eta int64, activeNIC, activeMAC, errMsg string) error {
	res, err := s.db.Exec(`
		UPDATE tasks
		SET status = ?,
		    progress_percent = ?,
		    speed_bps = ?,
		    bytes_transferred = ?,
		    bytes_total = ?,
		    eta_seconds = ?,
		    active_nic = COALESCE(NULLIF(?, ''), active_nic),
		    active_mac = COALESCE(NULLIF(?, ''), active_mac),
		    error_message = ?,
		    started_at = CASE WHEN started_at IS NULL AND ? = 'active' THEN CURRENT_TIMESTAMP ELSE started_at END,
		    finished_at = CASE WHEN ? IN ('completed', 'failed', 'cancelled') THEN CURRENT_TIMESTAMP ELSE finished_at END,
		    updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND status='active'
		  AND (type!='capture' OR ?!='completed' OR EXISTS (
			SELECT 1 FROM images WHERE images.id=tasks.image_id
			AND json_extract(images.manifest_json,'$.generation')=tasks.id
		  ))
    `, status, pct, speed, transferred, total, eta, activeNIC, activeMAC, errMsg, status, status, id, status)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		return sql.ErrNoRows
	}
	return err
}

func (s *Store) CancelTask(id int64) error {
	result, err := s.db.Exec(`
		UPDATE tasks SET status = 'cancelled', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND status IN ('pending', 'active')
	`, id)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return sql.ErrNoRows
	}
	return err
}

func (s *Store) CancelTasksByMulticastSession(sessionID int64) error {
	_, err := s.db.Exec(`
		UPDATE tasks SET status = 'cancelled', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE multicast_session_id = ? AND status IN ('pending', 'active')
	`, sessionID)
	return err
}

func (s *Store) CreateMulticastSession(ms *models.MulticastSession, hosts []int64) (*models.MulticastSession, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`
		INSERT INTO multicast_sessions (room_id, image_id, status, interface_name, mcast_addr, port, min_receivers, max_wait_sec, max_bitrate, ttl, total_partitions,name,bytes_total)
		VALUES (?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?,?,?)
	`, ms.RoomID, ms.ImageID, ms.InterfaceName, ms.McastAddr, ms.Port, ms.MinReceivers, ms.MaxWaitSec, ms.MaxBitrate, ms.TTL, ms.TotalPartitions, ms.Name, ms.BytesTotal)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	for _, hostID := range hosts {
		if _, err = tx.Exec(`INSERT INTO tasks(type,host_id,room_id,image_id,multicast_session_id,token) VALUES('multicast_deploy',?,(SELECT room_id FROM hosts WHERE id=?),?,?,?)`, hostID, hostID, ms.ImageID, id, generateToken()); err != nil {
			return nil, err
		}
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetMulticastSession(id)
}

func (s *Store) GetMulticastSession(id int64) (*models.MulticastSession, error) {
	row := s.db.QueryRow(`
		SELECT m.id, m.room_id, COALESCE(r.name, ''), m.image_id, COALESCE(i.name, ''),
		       m.status, m.interface_name, m.mcast_addr, m.port, m.min_receivers, m.max_wait_sec,
		       m.max_bitrate, m.ttl, m.connected_clients, m.current_partition, m.total_partitions,
		       m.progress_percent, m.speed_bps, m.pid, m.error_message, m.started_at, m.finished_at, m.created_at,m.name,m.bytes_sent,m.bytes_total,m.average_bps,m.retransmissions
		FROM multicast_sessions m
		LEFT JOIN rooms r ON r.id = m.room_id
		LEFT JOIN images i ON i.id = m.image_id
		WHERE m.id = ?
	`, id)
	return scanMulticast(row)
}

func (s *Store) ListMulticastSessions(limit int) ([]models.MulticastSession, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := s.db.Query(`
		SELECT m.id, m.room_id, COALESCE(r.name, ''), m.image_id, COALESCE(i.name, ''),
		       m.status, m.interface_name, m.mcast_addr, m.port, m.min_receivers, m.max_wait_sec,
		       m.max_bitrate, m.ttl, m.connected_clients, m.current_partition, m.total_partitions,
		       m.progress_percent, m.speed_bps, m.pid, m.error_message, m.started_at, m.finished_at, m.created_at,m.name,m.bytes_sent,m.bytes_total,m.average_bps,m.retransmissions
		FROM multicast_sessions m
		LEFT JOIN rooms r ON r.id = m.room_id
		LEFT JOIN images i ON i.id = m.image_id
		WHERE m.status IN ('waiting','running') OR m.id IN (SELECT id FROM multicast_sessions ORDER BY id DESC LIMIT ?) ORDER BY m.id DESC
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var sessions []models.MulticastSession
	for rows.Next() {
		ms, err := scanMulticast(rows)
		if err != nil {
			return nil, err
		}
		sessions = append(sessions, *ms)
	}
	return sessions, rows.Err()
}

func (s *Store) UpdateMulticastSession(id int64, status string, connectedClients, currPart int, pct float64, speed int64, pid int, errMsg string) error {
	_, err := s.db.Exec(`
		UPDATE multicast_sessions
		SET status = ?,
		    connected_clients = ?,
		    current_partition = ?,
		    progress_percent = ?,
		    speed_bps = ?,
		    pid = ?,
		    error_message = ?,
		    started_at = CASE WHEN started_at IS NULL AND ? = 'running' THEN CURRENT_TIMESTAMP ELSE started_at END,
		    finished_at = CASE WHEN ? IN ('completed', 'failed', 'cancelled') THEN CURRENT_TIMESTAMP ELSE finished_at END
		WHERE id = ? AND status IN ('waiting','running')
    `, status, connectedClients, currPart, pct, speed, pid, errMsg, status, status, id)
	return err
}

func scanTask(rs rowScanner) (*models.Task, error) {
	var t models.Task
	var roomID, mcastID sql.NullInt64
	var startedAt, finishedAt sql.NullTime
	err := rs.Scan(
		&t.ID, &t.Type, &t.HostID, &t.HostName, &t.HostMAC,
		&roomID, &t.ImageID, &t.ImageName, &mcastID,
		&t.Status, &t.ProgressPercent, &t.SpeedBps, &t.BytesTransferred, &t.BytesTotal,
		&t.ETASeconds, &t.ActiveNIC, &t.ActiveMAC, &t.Token, &t.ErrorMessage,
		&startedAt, &finishedAt, &t.CreatedAt, &t.UpdatedAt, &t.ReadyPartition, &t.LinkSpeed, &t.DiskID,
	)
	if err != nil {
		return nil, err
	}
	if roomID.Valid {
		v := roomID.Int64
		t.RoomID = &v
	}
	if mcastID.Valid {
		v := mcastID.Int64
		t.MulticastSessionID = &v
	}
	if startedAt.Valid {
		v := startedAt.Time
		t.StartedAt = &v
	}
	if finishedAt.Valid {
		v := finishedAt.Time
		t.FinishedAt = &v
	}
	return &t, nil
}

func scanMulticast(rs rowScanner) (*models.MulticastSession, error) {
	var m models.MulticastSession
	var roomID sql.NullInt64
	var startedAt, finishedAt sql.NullTime
	err := rs.Scan(
		&m.ID, &roomID, &m.RoomName, &m.ImageID, &m.ImageName,
		&m.Status, &m.InterfaceName, &m.McastAddr, &m.Port, &m.MinReceivers, &m.MaxWaitSec,
		&m.MaxBitrate, &m.TTL, &m.ConnectedClients, &m.CurrentPartition, &m.TotalPartitions,
		&m.ProgressPercent, &m.SpeedBps, &m.PID, &m.ErrorMessage, &startedAt, &finishedAt, &m.CreatedAt, &m.Name, &m.BytesSent, &m.BytesTotal, &m.AverageBps, &m.Retransmissions,
	)
	if err != nil {
		return nil, err
	}
	if roomID.Valid {
		v := roomID.Int64
		m.RoomID = &v
	}
	if startedAt.Valid {
		v := startedAt.Time
		m.StartedAt = &v
	}
	if finishedAt.Valid {
		v := finishedAt.Time
		m.FinishedAt = &v
	}
	return &m, nil
}

func (s *Store) Claim(id int64, hostID int64) (*models.Task, error) {
	res, err := s.db.Exec(`UPDATE tasks SET token=?,status='active',started_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
 WHERE id=? AND host_id=? AND status='pending'
 AND EXISTS(SELECT 1 FROM hosts WHERE id=tasks.host_id AND enabled=1)
 AND EXISTS(SELECT 1 FROM images WHERE id=tasks.image_id AND is_enabled=1 AND (tasks.type!='capture' OR is_protected=0))
 AND (type='multicast_deploy' OR (SELECT COUNT(*) FROM tasks WHERE status='active' AND type!='multicast_deploy') <
 COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key='max_active_tasks'),100))`, generateToken(), id, hostID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return nil, sql.ErrNoRows
	}
	return s.GetTask(id)
}

func (s *Store) Heartbeat(id int64, ready, link int) error {
	res, err := s.db.Exec(`UPDATE tasks SET updated_at=CURRENT_TIMESTAMP,ready_partition=MAX(ready_partition,?),link_speed_mbps=MAX(link_speed_mbps,?) WHERE id=? AND status='active'`, ready, link, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return sql.ErrNoRows
	}
	return nil
}

func (s *Store) Receivers(session int64) ([]models.Task, error) {
	rows, err := s.db.Query(`SELECT t.id,t.status,t.ready_partition,t.updated_at,h.name,t.active_nic,t.active_mac,t.link_speed_mbps,t.error_message FROM tasks t JOIN hosts h ON h.id=t.host_id WHERE multicast_session_id=? ORDER BY h.name`, session)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var tasks []models.Task
	for rows.Next() {
		var t models.Task
		if err := rows.Scan(&t.ID, &t.Status, &t.ReadyPartition, &t.UpdatedAt, &t.HostName, &t.ActiveNIC, &t.ActiveMAC, &t.LinkSpeed, &t.ErrorMessage); err != nil {
			return nil, err
		}
		tasks = append(tasks, t)
	}
	return tasks, rows.Err()
}

func (s *Store) CloseEnrollment(session int64) error {
	_, err := s.db.Exec(`UPDATE tasks SET status='failed',finished_at=CURRENT_TIMESTAMP,error_message='Missed multicast start' WHERE multicast_session_id=? AND ready_partition=0 AND status IN ('pending','active')`, session)
	return err
}
func (s *Store) SetTransfer(id, sent, avg int64, retries *int64) {
	_, _ = s.db.Exec("UPDATE multicast_sessions SET bytes_sent=?,average_bps=?,retransmissions=? WHERE id=? AND finished_at IS NULL", sent, avg, retries, id)
}

func (s *Store) FailAbandoned(restart bool) error {
	if restart {
		if _, err := s.db.Exec(`UPDATE multicast_sessions SET status='failed',pid=0,finished_at=CURRENT_TIMESTAMP,error_message='Server restarted' WHERE status IN ('waiting','running')`); err != nil {
			return err
		}
	}
	_, err := s.db.Exec(`UPDATE tasks SET status='failed',error_message='Client timed out or session ended',finished_at=CURRENT_TIMESTAMP WHERE (status='active' AND updated_at < datetime('now','-15 minutes')) OR (status IN ('pending','active') AND multicast_session_id IN (SELECT id FROM multicast_sessions WHERE finished_at IS NOT NULL))`)
	return err
}
