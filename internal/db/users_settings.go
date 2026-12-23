package db

import (
	"database/sql"
	"errors"
	"strconv"

	"github.com/mist-project/mist/internal/models"
)

func (s *Store) CountUsers() (int, error) {
	var count int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count)
	return count, err
}

func (s *Store) CreateUser(username, passwordHash, role string) (*models.User, error) {
	res, err := s.db.Exec(
		`INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)`,
		username, passwordHash, role,
	)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return s.GetUserByID(id)
}

func (s *Store) GetUserByID(id int64) (*models.User, error) {
	u := &models.User{}
	err := s.db.QueryRow(
		`SELECT id, username, password_hash, initial_code_hash, role, created_at, updated_at FROM users WHERE id = ?`,
		id,
	).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.InitialCodeHash, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *Store) GetUserByUsername(username string) (*models.User, error) {
	u := &models.User{}
	err := s.db.QueryRow(
		`SELECT id, username, password_hash, initial_code_hash, role, created_at, updated_at FROM users WHERE username = ?`,
		username,
	).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.InitialCodeHash, &u.Role, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *Store) UpdateUserPassword(username, passwordHash string) error {
	_, err := s.db.Exec(
		`UPDATE users SET password_hash = ?, initial_code_hash = '', updated_at = CURRENT_TIMESTAMP WHERE username = ?`,
		passwordHash, username,
	)
	return err
}

func (s *Store) GetSetting(key, fallback string) string {
	var val string
	err := s.db.QueryRow(`SELECT value FROM settings WHERE key = ?`, key).Scan(&val)
	if errors.Is(err, sql.ErrNoRows) || err != nil {
		return fallback
	}
	return val
}

func (s *Store) SetSetting(key, value string) error {
	_, err := s.db.Exec(
		`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, value,
	)
	return err
}

func (s *Store) GetAllSettings() (map[string]string, error) {
	rows, err := s.db.Query(`SELECT key, value FROM settings ORDER BY key`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string]string)
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		out[k] = v
	}
	return out, rows.Err()
}

func (s *Store) GetMulticastDefaults(fallbackIface string) models.MulticastDefaults {
	minR, _ := strconv.Atoi(s.GetSetting("mcast_min_receivers", "1"))
	if minR < 1 {
		minR = 1
	}
	maxWait, _ := strconv.Atoi(s.GetSetting("mcast_max_wait_sec", "120"))
	if maxWait < 10 {
		maxWait = 120
	}
	ttl, _ := strconv.Atoi(s.GetSetting("mcast_ttl", "1"))
	if ttl < 1 {
		ttl = 1
	}
	return models.MulticastDefaults{
		Address:      s.GetSetting("mcast_addr", "239.10.10.10"),
		Interface:    s.GetSetting("mcast_interface", fallbackIface),
		MinReceivers: minR,
		MaxWaitSec:   maxWait,
		MaxBitrate:   s.GetSetting("mcast_max_bitrate", ""),
		TTL:          ttl,
	}
}

func (s *Store) CreateInitialAdmin(username, hash string) (*models.User, error) {
	res, err := s.db.Exec(`INSERT INTO users(username,password_hash,role) SELECT ?,?,'admin' WHERE NOT EXISTS(SELECT 1 FROM users)`, username, hash)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return nil, errors.New("admin already configured")
	}
	return s.GetUserByUsername(username)
}

// InitInstallerAdmin cannot reset an existing installation, even on a retry.
func (s *Store) InitInstallerAdmin(passwordHash, codeHash string) error {
	if passwordHash == "" || codeHash == "" {
		return errors.New("missing initial credentials")
	}
	result, err := s.db.Exec(`INSERT INTO users (username,password_hash,initial_code_hash,role)
 SELECT 'mist',?,?,'admin' WHERE NOT EXISTS (SELECT 1 FROM users)`, passwordHash, codeHash)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		return errors.New("admin already configured")
	}
	return nil
}

// FinishFirstLogin consumes the code and replaces the temporary password atomically.
func (s *Store) FinishFirstLogin(u *models.User, hash string) error {
	result, err := s.db.Exec(`UPDATE users SET password_hash=?,initial_code_hash='',updated_at=CURRENT_TIMESTAMP
 WHERE id=? AND password_hash=? AND initial_code_hash=? AND initial_code_hash<>''`, hash, u.ID, u.PasswordHash, u.InitialCodeHash)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n != 1 {
		return errors.New("initial password already changed")
	}
	return nil
}

// SetSettings commits a multi-field form as one change.
func (s *Store) SetSettings(values map[string]string) error {
	if len(values) == 0 {
		return nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for key, value := range values {
		if _, err = tx.Exec("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, value); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// A legacy room with its own directed broadcast takes precedence.
func (s *Store) WakeAddress(roomBroadcast string) string {
	if roomBroadcast != "" && roomBroadcast != "255.255.255.255" {
		return roomBroadcast
	}
	return s.GetSetting("wol_broadcast", "255.255.255.255")
}
