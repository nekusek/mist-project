package db

import (
	"database/sql"
	"errors"
)

func (s *Store) LockUpdate(version string) error {
	res, err := s.db.Exec(`INSERT INTO settings(key,value)
 SELECT 'update_lock',? WHERE NOT EXISTS(SELECT 1 FROM tasks WHERE status IN ('pending','active'))
 AND NOT EXISTS(SELECT 1 FROM multicast_sessions WHERE status IN ('waiting','running'))
 ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE settings.value=''`, version)
	if err != nil {
		return err
	}
	if count, e := res.RowsAffected(); e != nil || count != 1 {
		return errors.New("pending tasks, active sessions or another update prevent installation")
	}
	return nil
}
func (s *Store) FinishUpdate(version string) error {
	_, err := s.db.Exec("DELETE FROM settings WHERE key='update_lock' AND value=?", version)
	return err
}
func (s *Store) Backup(path string) error {
	if _, err := s.db.Exec("VACUUM INTO ?", path); err != nil {
		return err
	}
	copyDB, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	defer copyDB.Close()
	if _, err = copyDB.Exec("DELETE FROM settings WHERE key='update_lock'"); err != nil {
		return err
	}
	var result string
	if err = copyDB.QueryRow("PRAGMA integrity_check").Scan(&result); err != nil {
		return err
	}
	if result != "ok" {
		return errors.New("backup integrity check failed")
	}
	return nil
}
