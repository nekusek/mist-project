package db

import (
	"database/sql"

	"github.com/mist-project/mist/internal/models"
)

func (s *Store) ListRooms() ([]models.Room, error) {
	rows, err := s.db.Query(`
		SELECT r.id, r.name, r.description, r.subnet_cidr, r.broadcast_ip, r.default_image_id,
		       COUNT(h.id) AS host_count, r.created_at, r.updated_at
		FROM rooms r
		LEFT JOIN hosts h ON h.room_id = r.id
		GROUP BY r.id
		ORDER BY r.name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var rooms []models.Room
	for rows.Next() {
		var rm models.Room
		var defImg sql.NullInt64
		if err := rows.Scan(
			&rm.ID, &rm.Name, &rm.Description, &rm.SubnetCIDR, &rm.BroadcastIP,
			&defImg, &rm.HostCount, &rm.CreatedAt, &rm.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if defImg.Valid {
			v := defImg.Int64
			rm.DefaultImageID = &v
		}
		rooms = append(rooms, rm)
	}
	return rooms, rows.Err()
}

func (s *Store) GetRoom(id int64) (*models.Room, error) {
	var rm models.Room
	var defImg sql.NullInt64
	err := s.db.QueryRow(`
		SELECT r.id, r.name, r.description, r.subnet_cidr, r.broadcast_ip, r.default_image_id,
		       (SELECT COUNT(*) FROM hosts WHERE room_id = r.id), r.created_at, r.updated_at
		FROM rooms r WHERE r.id = ?
	`, id).Scan(
		&rm.ID, &rm.Name, &rm.Description, &rm.SubnetCIDR, &rm.BroadcastIP,
		&defImg, &rm.HostCount, &rm.CreatedAt, &rm.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	if defImg.Valid {
		v := defImg.Int64
		rm.DefaultImageID = &v
	}
	return &rm, nil
}

func (s *Store) CreateRoom(rm *models.Room) (*models.Room, error) {
	bcast := rm.BroadcastIP
	if bcast == "" {
		bcast = "255.255.255.255"
	}
	res, err := s.db.Exec(
		`INSERT INTO rooms (name, description, subnet_cidr, broadcast_ip, default_image_id) VALUES (?, ?, ?, ?, ?)`,
		rm.Name, rm.Description, rm.SubnetCIDR, bcast, rm.DefaultImageID,
	)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return s.GetRoom(id)
}

func (s *Store) UpdateRoom(id int64, rm *models.Room) (*models.Room, error) {
	bcast := rm.BroadcastIP
	if bcast == "" {
		bcast = "255.255.255.255"
	}
	_, err := s.db.Exec(
		`UPDATE rooms SET name = ?, description = ?, subnet_cidr = ?, broadcast_ip = ?, default_image_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		rm.Name, rm.Description, rm.SubnetCIDR, bcast, rm.DefaultImageID, id,
	)
	if err != nil {
		return nil, err
	}
	return s.GetRoom(id)
}

func (s *Store) DeleteRoom(id int64) error {
	_, err := s.db.Exec(`DELETE FROM rooms WHERE id = ?`, id)
	return err
}
