package db

import (
	"database/sql"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"
)

type HostGroup struct {
	ID      int64   `json:"id"`
	Name    string  `json:"name"`
	HostIDs []int64 `json:"host_ids"`
}

func (s *Store) ListHostGroups() ([]HostGroup, error) {
	rows, err := s.db.Query(`SELECT g.id,g.name,m.host_id FROM host_groups g
 LEFT JOIN host_group_members m ON m.group_id=g.id ORDER BY g.name,g.id,m.host_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	groups := []HostGroup{}
	for rows.Next() {
		var g HostGroup
		var member sql.NullInt64
		if err := rows.Scan(&g.ID, &g.Name, &member); err != nil {
			return nil, err
		}
		if len(groups) == 0 || groups[len(groups)-1].ID != g.ID {
			g.HostIDs = []int64{}
			groups = append(groups, g)
		}
		if member.Valid {
			current := &groups[len(groups)-1]
			current.HostIDs = append(current.HostIDs, member.Int64)
		}
	}
	return groups, rows.Err()
}

func (s *Store) SaveHostGroup(id int64, name string, ids []int64) (HostGroup, error) {
	g := HostGroup{ID: id, Name: strings.TrimSpace(name), HostIDs: ids}
	if g.Name == "" || utf8.RuneCountInString(g.Name) > 80 || strings.IndexFunc(g.Name, unicode.IsControl) >= 0 || len(ids) == 0 {
		return g, errors.New("A group needs a name and at least one computer")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return g, err
	}
	defer tx.Rollback()
	if id == 0 {
		res, err := tx.Exec("INSERT INTO host_groups(name) VALUES (?)", g.Name)
		if err != nil {
			return g, err
		}
		g.ID, err = res.LastInsertId()
		if err != nil {
			return g, err
		}
	} else {
		res, err := tx.Exec("UPDATE host_groups SET name=? WHERE id=?", g.Name, id)
		if err != nil {
			return g, err
		}
		if n, err := res.RowsAffected(); err != nil || n != 1 {
			return g, sql.ErrNoRows
		}
		if _, err = tx.Exec("DELETE FROM host_group_members WHERE group_id=?", id); err != nil {
			return g, err
		}
	}
	for _, member := range ids {
		if _, err = tx.Exec("INSERT INTO host_group_members(group_id,host_id) VALUES (?,?)", g.ID, member); err != nil {
			return g, err
		}
	}
	return g, tx.Commit()
}

func (s *Store) DeleteHostGroup(id int64) error {
	res, err := s.db.Exec("DELETE FROM host_groups WHERE id=?", id)
	if err != nil {
		return err
	}
	if count, err := res.RowsAffected(); err != nil || count != 1 {
		return sql.ErrNoRows
	}
	return nil
}
