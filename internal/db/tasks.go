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
		       t.started_at, t.finished_at, t.created_at, t.updated_at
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
		       t.started_at, t.finished_at, t.created_at, t.updated_at
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		WHERE t.token = ?
	`, token)
	return scanTask(row)
}

func (s *Store) GetPendingTaskForHost(hostID int64) (*models.Task, error) {
	row := s.db.QueryRow(`
		SELECT t.id, t.type, t.host_id, COALESCE(h.name, ''), COALESCE(h.primary_mac, ''),
		       t.room_id, t.image_id, COALESCE(i.name, ''), t.multicast_session_id,
		       t.status, t.progress_percent, t.speed_bps, t.bytes_transferred, t.bytes_total,
		       t.eta_seconds, t.active_nic, t.active_mac, t.token, t.error_message,
		       t.started_at, t.finished_at, t.created_at, t.updated_at
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		WHERE t.host_id = ? AND t.status IN ('pending', 'active')
		ORDER BY t.created_at ASC LIMIT 1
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
		       t.started_at, t.finished_at, t.created_at, t.updated_at
		FROM tasks t
		LEFT JOIN hosts h ON h.id = t.host_id
		LEFT JOIN images i ON i.id = t.image_id
		ORDER BY t.created_at DESC LIMIT ?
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
	_, err := s.db.Exec(`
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
		WHERE id = ?
	`, status, pct, speed, transferred, total, eta, activeNIC, activeMAC, errMsg, status, status, id)
	return err
}

func (s *Store) CancelTask(id int64) error {
	_, err := s.db.Exec(`
		UPDATE tasks SET status = 'cancelled', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND status IN ('pending', 'active')
	`, id)
	return err
}

func (s *Store) CancelTasksByMulticastSession(sessionID int64) error {
	_, err := s.db.Exec(`
		UPDATE tasks SET status = 'cancelled', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE multicast_session_id = ? AND status IN ('pending', 'active')
	`, sessionID)
	return err
}

func (s *Store) CreateMulticastSession(ms *models.MulticastSession) (*models.MulticastSession, error) {
	res, err := s.db.Exec(`
		INSERT INTO multicast_sessions (room_id, image_id, status, interface_name, mcast_addr, port, min_receivers, max_wait_sec, max_bitrate, ttl, total_partitions)
		VALUES (?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?)
	`, ms.RoomID, ms.ImageID, ms.InterfaceName, ms.McastAddr, ms.Port, ms.MinReceivers, ms.MaxWaitSec, ms.MaxBitrate, ms.TTL, ms.TotalPartitions)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return s.GetMulticastSession(id)
}

func (s *Store) GetMulticastSession(id int64) (*models.MulticastSession, error) {
	row := s.db.QueryRow(`
		SELECT m.id, m.room_id, COALESCE(r.name, ''), m.image_id, COALESCE(i.name, ''),
		       m.status, m.interface_name, m.mcast_addr, m.port, m.min_receivers, m.max_wait_sec,
		       m.max_bitrate, m.ttl, m.connected_clients, m.current_partition, m.total_partitions,
		       m.progress_percent, m.speed_bps, m.pid, m.error_message, m.started_at, m.finished_at, m.created_at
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
		       m.progress_percent, m.speed_bps, m.pid, m.error_message, m.started_at, m.finished_at, m.created_at
		FROM multicast_sessions m
		LEFT JOIN rooms r ON r.id = m.room_id
		LEFT JOIN images i ON i.id = m.image_id
		ORDER BY m.created_at DESC LIMIT ?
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
		WHERE id = ?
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
		&startedAt, &finishedAt, &t.CreatedAt, &t.UpdatedAt,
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
		&m.ProgressPercent, &m.SpeedBps, &m.PID, &m.ErrorMessage, &startedAt, &finishedAt, &m.CreatedAt,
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
