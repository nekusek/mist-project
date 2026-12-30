package db

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

const hostSelectCols = `
	h.id, h.name, h.room_id, COALESCE(r.name, ''), h.primary_mac, h.ip_address,
	h.image_id, h.arch, h.boot_mode, h.manufacturer, h.product_name, h.serial_number,
	h.cpu_model, h.ram_bytes, h.disk_model, h.disk_size_bytes,
	h.notes, h.asset_tag, h.enabled, h.ad_join, h.ad_domain, h.ad_ou, h.hostname_changer,
	h.last_seen_at, h.created_at, h.updated_at,h.board_model,h.disks_json,h.capture_disk_id,h.deploy_disk_id,h.local_boot
`

func (s *Store) ListHosts(roomID *int64) ([]models.Host, error) {
	query := `SELECT ` + hostSelectCols + ` FROM hosts h LEFT JOIN rooms r ON r.id = h.room_id`
	var args []any
	if roomID != nil {
		query += ` WHERE h.room_id = ?`
		args = append(args, *roomID)
	}
	query += ` ORDER BY h.name ASC`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var hosts []models.Host
	for rows.Next() {
		h, err := scanHost(rows)
		if err != nil {
			return nil, err
		}
		hosts = append(hosts, *h)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range hosts {
		nics, err := s.ListHostNICs(hosts[i].ID)
		if err == nil {
			hosts[i].NICs = nics
		}
	}
	return hosts, nil
}

func (s *Store) GetHost(id int64) (*models.Host, error) {
	row := s.db.QueryRow(`SELECT `+hostSelectCols+` FROM hosts h LEFT JOIN rooms r ON r.id = h.room_id WHERE h.id = ?`, id)
	h, err := scanHost(row)
	if err != nil {
		return nil, err
	}
	h.NICs, _ = s.ListHostNICs(h.ID)
	return h, nil
}

func (s *Store) FindHostByMAC(mac string) (*models.Host, error) {
	norm := NormalizeMAC(mac)
	var hostID int64
	if norm == "" {
		return nil, errors.New("invalid MAC address")
	}
	err := s.db.QueryRow(`SELECT min(id) FROM (SELECT id FROM hosts WHERE primary_mac=? UNION SELECT host_id FROM host_nics WHERE mac_address=?) HAVING COUNT(*)=1`, norm, norm).Scan(&hostID)
	if err != nil {
		return nil, err
	}
	return s.GetHost(hostID)
}

func (s *Store) CreateHost(h *models.Host) (*models.Host, error) {
	mac := NormalizeMAC(h.PrimaryMAC)
	if mac == "" {
		return nil, errors.New("invalid primary MAC address")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	arch := h.Arch
	if arch == "" {
		arch = "x86_64"
	}
	bootMode := h.BootMode
	if bootMode == "" {
		bootMode = "uefi"
	}
	enabled, adJoin, hostChanger := boolToInt(h.Enabled), boolToInt(h.ADJoin), boolToInt(h.HostnameChanger)

	res, err := tx.Exec(`
		INSERT INTO hosts (name, room_id, primary_mac, ip_address, image_id, arch, boot_mode,
		                   manufacturer, product_name, serial_number, cpu_model, ram_bytes, disk_model, disk_size_bytes,
		                   notes, asset_tag, enabled, ad_join, ad_domain, ad_ou, hostname_changer)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, h.Name, h.RoomID, mac, h.IPAddress, h.ImageID, arch, bootMode,
		h.Manufacturer, h.ProductName, h.SerialNumber, h.CPUModel, h.RAMBytes, h.DiskModel, h.DiskSizeBytes,
		h.Notes, h.AssetTag, enabled, adJoin, h.ADDomain, h.ADOU, hostChanger)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	if err = saveNICs(tx, id, mac, h.NICs); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetHost(id)
}

func (s *Store) UpdateHost(id int64, h *models.Host) (*models.Host, error) {
	mac := NormalizeMAC(h.PrimaryMAC)
	if mac == "" {
		return nil, errors.New("invalid primary MAC address")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if h.LocalBoot != "" && h.LocalBoot != "windows" && h.LocalBoot != "ubuntu" {
		return nil, errors.New("invalid local boot system")
	}
	// Validate against stored registration data, never the PUT body.
	var raw, capture, deploy string
	var wasEnabled bool
	if err = tx.QueryRow("SELECT disks_json,capture_disk_id,deploy_disk_id,enabled FROM hosts WHERE id=?", id).Scan(&raw, &capture, &deploy, &wasEnabled); err != nil {
		return nil, err
	}
	diskChanged := h.CaptureDiskID != capture || h.DeployDiskID != deploy
	if diskChanged {
		var disks []models.Disk
		if err = json.Unmarshal([]byte(raw), &disks); err != nil {
			return nil, err
		}
		identifyDisks(disks)
		valid := map[string]bool{"": true}
		for _, d := range disks {
			valid[d.ID] = true
		}
		if (capture != h.CaptureDiskID && !valid[h.CaptureDiskID]) || (deploy != h.DeployDiskID && !valid[h.DeployDiskID]) {
			return nil, errors.New("disk missing or ambiguous, refresh the computer inventory")
		}
	}
	if diskChanged || (wasEnabled && !h.Enabled) {
		var busy bool
		if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM tasks WHERE host_id=? AND status IN ('pending','active'))", id).Scan(&busy); err != nil {
			return nil, err
		}
		if busy && wasEnabled && !h.Enabled {
			return nil, errors.New("Finish or cancel queued tasks before disabling this host")
		}
		if busy {
			return nil, errors.New("finish or cancel queued tasks before changing disks")
		}
	}
	_, err = tx.Exec(`
		UPDATE hosts
		SET name = ?, room_id = ?, primary_mac = ?, ip_address = ?, image_id = ?, arch = ?, boot_mode = ?,
		    manufacturer = ?, product_name = ?, serial_number = ?, cpu_model = ?, ram_bytes = ?,
		    disk_model = ?, disk_size_bytes = ?, capture_disk_id = ?, deploy_disk_id = ?, local_boot = ?,
		    notes = ?, asset_tag = ?, enabled = ?, ad_join = ?, ad_domain = ?, ad_ou = ?, hostname_changer = ?,
		    updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, h.Name, h.RoomID, mac, h.IPAddress, h.ImageID, h.Arch, h.BootMode,
		h.Manufacturer, h.ProductName, h.SerialNumber, h.CPUModel, h.RAMBytes,
		h.DiskModel, h.DiskSizeBytes, h.CaptureDiskID, h.DeployDiskID, h.LocalBoot,
		h.Notes, h.AssetTag, boolToInt(h.Enabled), boolToInt(h.ADJoin), h.ADDomain, h.ADOU, boolToInt(h.HostnameChanger), id)
	if err != nil {
		return nil, err
	}
	if err = saveNICs(tx, id, mac, h.NICs); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetHost(id)
}

func (s *Store) UpdateHostInventory(id int64, ip, arch, bootMode, mfg, product, serial, cpu string, ram int64, diskModel string, diskSize int64, nics []models.HostNIC, board string, disks []models.Disk) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	data, _ := json.Marshal(disks)
	_, err = tx.Exec(`
		UPDATE hosts
		SET board_model=coalesce(nullif(?,''),board_model), disks_json=coalesce(nullif(?,'null'),disks_json),ip_address = COALESCE(NULLIF(?, ''), ip_address),
		    arch = COALESCE(NULLIF(?, ''), arch),
		    boot_mode = COALESCE(NULLIF(?, ''), boot_mode),
		    manufacturer = COALESCE(NULLIF(?, ''), manufacturer),
		    product_name = COALESCE(NULLIF(?, ''), product_name),
		    serial_number = COALESCE(NULLIF(?, ''), serial_number),
		    cpu_model = COALESCE(NULLIF(?, ''), cpu_model),
		    ram_bytes = CASE WHEN ? > 0 THEN ? ELSE ram_bytes END,
		    disk_model = COALESCE(NULLIF(?, ''), disk_model),
		    disk_size_bytes = CASE WHEN ? > 0 THEN ? ELSE disk_size_bytes END,
		    last_seen_at = CURRENT_TIMESTAMP,
		    updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, board, string(data), ip, arch, bootMode, mfg, product, serial, cpu, ram, ram, diskModel, diskSize, diskSize, id)
	if err != nil {
		return err
	}
	var mac string
	if err := tx.QueryRow("SELECT primary_mac FROM hosts WHERE id=?", id).Scan(&mac); err != nil {
		return err
	}
	if err := saveNICs(tx, id, mac, nics); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) TouchHostSeen(id int64, ip string) {
	_, _ = s.db.Exec(
		`UPDATE hosts SET last_seen_at = CURRENT_TIMESTAMP, ip_address = COALESCE(NULLIF(?, ''), ip_address) WHERE id = ?`,
		strings.TrimSpace(ip), id,
	)
}

func (s *Store) DeleteHost(id int64) error {
	_, err := s.db.Exec(`DELETE FROM hosts WHERE id = ?`, id)
	return err
}

func (s *Store) BatchAssignRoomImage(roomID, imageID int64) error {
	_, err := s.db.Exec(`UPDATE hosts SET image_id = ?, updated_at = CURRENT_TIMESTAMP WHERE room_id = ?`, imageID, roomID)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`UPDATE rooms SET default_image_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, imageID, roomID)
	return err
}

func (s *Store) ListHostNICs(hostID int64) ([]models.HostNIC, error) {
	rows, err := s.db.Query(`
		SELECT id, host_id, mac_address, interface_name, link_speed_mbps, driver, is_primary, last_carrier
		FROM host_nics WHERE host_id = ? ORDER BY is_primary DESC, id ASC
	`, hostID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var nics []models.HostNIC
	for rows.Next() {
		var n models.HostNIC
		var isPrim, carrier int
		if err := rows.Scan(&n.ID, &n.HostID, &n.MACAddress, &n.InterfaceName, &n.LinkSpeedMbps, &n.Driver, &isPrim, &carrier); err != nil {
			return nil, err
		}
		n.IsPrimary = isPrim == 1
		n.LastCarrier = carrier == 1
		nics = append(nics, n)
	}
	return nics, rows.Err()
}

func saveNICs(tx *sql.Tx, hostID int64, primary string, nics []models.HostNIC) error {
	found := false
	for _, n := range nics {
		if NormalizeMAC(n.MACAddress) == primary {
			found = true
		}
	}
	if !found {
		nics = append(nics, models.HostNIC{MACAddress: primary, IsPrimary: true})
	}
	if _, err := tx.Exec("UPDATE host_nics SET is_primary=0 WHERE host_id=?", hostID); err != nil {
		return err
	}
	for _, n := range nics {
		mac := NormalizeMAC(n.MACAddress)
		if mac == "" {
			return errors.New("invalid NIC MAC address")
		}
		var conflict bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM hosts WHERE primary_mac=? AND id!=? UNION SELECT 1 FROM host_nics WHERE mac_address=? AND host_id!=?)`, mac, hostID, mac, hostID).Scan(&conflict); err != nil {
			return err
		}
		if conflict {
			return errors.New("MAC belongs to a different host")
		}
		_, err := tx.Exec(`
            INSERT INTO host_nics (host_id, mac_address, interface_name, link_speed_mbps, driver, is_primary, last_carrier)
			VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(host_id, mac_address) DO UPDATE SET
				interface_name = COALESCE(NULLIF(excluded.interface_name, ''), host_nics.interface_name),
				link_speed_mbps = CASE WHEN excluded.link_speed_mbps > 0 THEN excluded.link_speed_mbps ELSE host_nics.link_speed_mbps END,
				driver = COALESCE(NULLIF(excluded.driver, ''), host_nics.driver),
				is_primary = excluded.is_primary,
				last_carrier = excluded.last_carrier
		`, hostID, mac, n.InterfaceName, n.LinkSpeedMbps, n.Driver, boolToInt(mac == primary), boolToInt(n.LastCarrier))
		if err != nil {
			return err
		}
	}
	return nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanHost(rs rowScanner) (*models.Host, error) {
	var h models.Host
	var roomID, imageID sql.NullInt64
	var lastSeen sql.NullTime
	var disks string
	var enabled, adJoin, hostChanger int
	err := rs.Scan(
		&h.ID, &h.Name, &roomID, &h.RoomName, &h.PrimaryMAC, &h.IPAddress,
		&imageID, &h.Arch, &h.BootMode, &h.Manufacturer, &h.ProductName, &h.SerialNumber,
		&h.CPUModel, &h.RAMBytes, &h.DiskModel, &h.DiskSizeBytes,
		&h.Notes, &h.AssetTag, &enabled, &adJoin, &h.ADDomain, &h.ADOU, &hostChanger,
		&lastSeen, &h.CreatedAt, &h.UpdatedAt, &h.BoardModel, &disks, &h.CaptureDiskID, &h.DeployDiskID, &h.LocalBoot,
	)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(disks), &h.Disks); err != nil {
		return nil, err
	}
	identifyDisks(h.Disks)
	h.Enabled = enabled == 1
	h.ADJoin = adJoin == 1
	h.HostnameChanger = hostChanger == 1
	if roomID.Valid {
		v := roomID.Int64
		h.RoomID = &v
	}
	if imageID.Valid {
		v := imageID.Int64
		h.ImageID = &v
	}
	if lastSeen.Valid {
		t := lastSeen.Time
		h.LastSeenAt = &t
	}
	return &h, nil
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
