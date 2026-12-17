package storage

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

type Manager struct {
	ImagesDir string
	TFTPDir   string
}

func New(imagesDir, tftpDir string) (*Manager, error) {
	if err := os.MkdirAll(imagesDir, 0o750); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(tftpDir, 0o755); err != nil {
		return nil, err
	}
	return &Manager{
		ImagesDir: imagesDir,
		TFTPDir:   tftpDir,
	}, nil
}

func (m *Manager) ImageDir(slug string) (string, error) {
	clean := filepath.Clean(slug)
	if clean == "." || clean == ".." || strings.ContainsAny(clean, `/\`) {
		return "", fmt.Errorf("invalid image slug %q", slug)
	}
	return filepath.Join(m.ImagesDir, clean), nil
}

func (m *Manager) ImageFilePath(slug, fileName string) (string, error) {
	dir, err := m.ImageDir(slug)
	if err != nil {
		return "", err
	}
	cleanFile := filepath.Base(fileName)
	if cleanFile == "." || cleanFile == ".." {
		return "", fmt.Errorf("invalid file name %q", fileName)
	}
	return filepath.Join(dir, cleanFile), nil
}

func (m *Manager) SaveStreamFile(slug, fileName string, r io.Reader, onProgress func(written int64)) (int64, error) {
	dir, err := m.ImageDir(slug)
	if err != nil {
		return 0, err
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return 0, err
	}

	dstPath, err := m.ImageFilePath(slug, fileName)
	if err != nil {
		return 0, err
	}
	tmpPath := dstPath + ".part"
	f, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o640)
	if err != nil {
		return 0, err
	}

	buf := make([]byte, 256*1024)
	var written int64
	for {
		n, readErr := r.Read(buf)
		if n > 0 {
			wn, writeErr := f.Write(buf[:n])
			written += int64(wn)
			if writeErr != nil {
				_ = f.Close()
				_ = os.Remove(tmpPath)
				return written, writeErr
			}
			if onProgress != nil {
				onProgress(written)
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			_ = f.Close()
			_ = os.Remove(tmpPath)
			return written, readErr
		}
	}
	if err := f.Close(); err != nil {
		return written, err
	}
	if err := os.Rename(tmpPath, dstPath); err != nil {
		return written, err
	}
	return written, nil
}

func (m *Manager) SaveManifest(slug string, manifest *models.ImageManifest) error {
	dir, err := m.ImageDir(slug)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return err
	}
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "manifest.json"), data, 0o640)
}

func (m *Manager) LoadManifest(slug string) (*models.ImageManifest, error) {
	p, err := m.ImageFilePath(slug, "manifest.json")
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		return nil, err
	}
	var manifest models.ImageManifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return nil, err
	}
	return &manifest, nil
}

func (m *Manager) DeleteImageDir(slug string) error {
	dir, err := m.ImageDir(slug)
	if err != nil {
		return err
	}
	return os.RemoveAll(dir)
}
