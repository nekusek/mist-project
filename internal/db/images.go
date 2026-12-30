package db

import (
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

var nonSlugRe = regexp.MustCompile(`[^a-z0-9-]+`)

func Slugify(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = strings.ReplaceAll(s, "_", "-")
	s = strings.ReplaceAll(s, " ", "-")
	s = nonSlugRe.ReplaceAllString(s, "")
	s = strings.Trim(s, "-")
	if s == "" {
		return "image"
	}
	return s
}

const imageSelectCols = `
	id, name, slug, os_type, disk_layout, image_type, partition_number, volume, resizable, is_protected, is_enabled, zstd_level,
	size_bytes, compressed_bytes, compression, description, manifest_json, captured_at, created_at, updated_at
`

func (s *Store) ListImages() ([]models.Image, error) {
	rows, err := s.db.Query(`SELECT ` + imageSelectCols + ` FROM images ORDER BY name ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var images []models.Image
	for rows.Next() {
		img, err := scanImage(rows)
		if err != nil {
			return nil, err
		}
		images = append(images, *img)
	}
	return images, rows.Err()
}

func (s *Store) GetImage(id int64) (*models.Image, error) {
	row := s.db.QueryRow(`SELECT `+imageSelectCols+` FROM images WHERE id = ?`, id)
	return scanImage(row)
}

func (s *Store) CreateImage(img *models.Image) (*models.Image, error) {
	if img.Slug != "" && Slugify(img.Slug) != img.Slug {
		return nil, errors.New("invalid slug")
	}
	slug := img.Slug
	if slug == "" {
		slug = Slugify(img.Name)
	}
	osType := img.OSType
	if osType == "" {
		osType = s.GetSetting("image_os", "windows")
	}
	layout := img.DiskLayout
	if layout == "" {
		layout = s.GetSetting("image_layout", "gpt")
	}
	imgType := img.ImageType
	if img.PartitionNumber > 0 {
		imgType = "single_partition"
	} else if imgType == "single_partition" {
		return nil, errors.New("partition number required")
	}
	if imgType == "" {
		imgType = "single_disk_resizable"
	}
	comp := img.Compression
	if comp == "" {
		comp = "zstd"
	}
	zstdLevel := img.ZstdLevel
	if zstdLevel == 0 {
		zstdLevel, _ = strconv.Atoi(s.GetSetting("image_zstd", "3"))
	}
	if zstdLevel < 1 || zstdLevel > 19 {
		zstdLevel = 3
	}
	manifestStr := "{}"
	res, err := s.db.Exec(`
		INSERT INTO images (name, slug, os_type, disk_layout, image_type, partition_number, volume, resizable, is_protected, is_enabled, zstd_level, compression, description, manifest_json)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, img.Name, slug, osType, layout, imgType, img.PartitionNumber, img.Volume, boolToInt(img.Resizable && img.PartitionNumber == 0 && imgType != "single_disk_non_resizable"), boolToInt(img.IsProtected), boolToInt(img.IsEnabled), zstdLevel, comp, img.Description, manifestStr)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return s.GetImage(id)
}

func (s *Store) UpdateImage(id int64, img *models.Image) (*models.Image, error) {
	imgType := img.ImageType
	if img.PartitionNumber > 0 {
		imgType = "single_partition"
	} else if imgType == "single_partition" {
		return nil, errors.New("partition number required")
	}
	if imgType == "" {
		imgType = "single_disk_resizable"
	}
	zstdLevel := img.ZstdLevel
	if zstdLevel < 1 || zstdLevel > 19 {
		zstdLevel = 3
	}
	res, err := s.db.Exec(`
		UPDATE images
		SET name = ?, os_type = ?, disk_layout = ?, image_type = ?, partition_number = ?, resizable = ?, is_protected = ?, is_enabled = ?, zstd_level = ?, description = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND NOT EXISTS (
			SELECT 1 FROM tasks WHERE image_id=images.id AND status IN ('pending','active')
			AND (?=0 OR (type='capture' AND ?=1))
		)
	`, img.Name, img.OSType, img.DiskLayout, imgType, img.PartitionNumber, boolToInt(img.Resizable && img.PartitionNumber == 0 && imgType != "single_disk_non_resizable"), boolToInt(img.IsProtected), boolToInt(img.IsEnabled), zstdLevel, img.Description, id, boolToInt(img.IsEnabled), boolToInt(img.IsProtected))
	if err != nil {
		return nil, err
	}
	if n, err := res.RowsAffected(); err != nil {
		return nil, err
	} else if n == 0 {
		return nil, errors.New("Finish or cancel imaging tasks before disabling or protecting this image")
	}
	return s.GetImage(id)
}

func (s *Store) UpdateImageManifest(id int64, manifest *models.ImageManifest, sizeBytes, compressedBytes int64) error {
	b, err := json.Marshal(manifest)
	if err != nil {
		return err
	}
	res, err := s.db.Exec(`
		UPDATE images
		SET disk_layout = ?, size_bytes = ?, compressed_bytes = ?, manifest_json = ?,
		    captured_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND is_protected=0 AND is_enabled=1 AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND image_id=images.id AND type='capture' AND status='active')
    `, manifest.DiskLayout, sizeBytes, compressedBytes, string(b), id, manifest.Generation)
	if err == nil {
		if n, _ := res.RowsAffected(); n != 1 {
			return sql.ErrNoRows
		}
	}
	return err
}

var ErrScheduledImage = errors.New("Remove deployment schedules that use this image before deleting it")

func (s *Store) DeleteImage(id int64) error {
	// ON DELETE SET NULL would silently detach a deployment's chosen image.
	// Paused schedules still need it when the administrator re-enables them.
	res, err := s.db.Exec(`DELETE FROM images WHERE id = ? AND NOT EXISTS (
		SELECT 1 FROM scheduled_tasks WHERE image_id=images.id AND action IN ('deploy','multicast_deploy')
		AND (schedule_type!='once' OR last_run_at IS NULL)
	)`, id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		if _, err := s.GetImage(id); err != nil {
			return err
		}
		return ErrScheduledImage
	}
	return err
}

func scanImage(rs rowScanner) (*models.Image, error) {
	var img models.Image
	var resizable, isProtected, isEnabled int
	var manifestStr string
	var capturedAt sql.NullTime
	err := rs.Scan(
		&img.ID, &img.Name, &img.Slug, &img.OSType, &img.DiskLayout, &img.ImageType, &img.PartitionNumber, &img.Volume,
		&resizable, &isProtected, &isEnabled, &img.ZstdLevel,
		&img.SizeBytes, &img.CompressedBytes, &img.Compression, &img.Description,
		&manifestStr, &capturedAt, &img.CreatedAt, &img.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	img.Resizable = resizable == 1
	img.IsProtected = isProtected == 1
	img.IsEnabled = isEnabled == 1
	if capturedAt.Valid {
		t := capturedAt.Time
		img.CapturedAt = &t
	}
	if manifestStr != "" && manifestStr != "{}" {
		var m models.ImageManifest
		if err := json.Unmarshal([]byte(manifestStr), &m); err == nil {
			img.Manifest = &m
		}
	}
	return &img, nil
}
