package storage

import (
	"fmt"
	"github.com/mist-project/mist/internal/models"
	"os"
	"path/filepath"
	"strings"
)

// ConfigureVolumes is called before the server starts accepting requests.
func (m *Manager) ConfigureVolumes(paths map[string]string) error {
	m.volumes = make(map[string]*Manager)
	seen := map[string]bool{filepath.Clean(m.ImagesDir): true}
	for name, dir := range paths {
		if !ValidSlug(name) || name == "default" || !filepath.IsAbs(dir) || dir != filepath.Clean(dir) || seen[dir] || dir == "/" || dir == m.TFTPDir {
			return fmt.Errorf("invalid or duplicate volume %q", name)
		}
		seen[dir] = true
		m.volumes[name] = &Manager{ImagesDir: dir, TFTPDir: m.TFTPDir, verified: make(map[string]fileStamp)}
	}
	return nil
}
func (m *Manager) Volume(name string) (*Manager, error) {
	if name == "" {
		return m, nil
	}
	v := m.volumes[name]
	if v == nil {
		return nil, fmt.Errorf("unknown volume %q", name)
	}
	// An unmounted filesystem can otherwise look like a writable empty directory.
	file := filepath.Join(v.ImagesDir, ".mist-volume")
	info, err := os.Lstat(file)
	if err == nil && info.Mode().IsRegular() && info.Size() <= 256 {
		b, e := os.ReadFile(file)
		if e == nil && strings.TrimSpace(string(b)) == name {
			return v, nil
		}
	}
	return nil, fmt.Errorf("volume %q unavailable, check mount and .mist-volume", name)
}
func (m *Manager) Usage() map[string]models.DiskUsage {
	out := map[string]models.DiskUsage{"default": GetDiskUsage(m.ImagesDir)}
	for name, v := range m.volumes {
		if _, err := m.Volume(name); err != nil {
			out[name] = models.DiskUsage{Path: v.ImagesDir}
			continue
		}
		out[name] = GetDiskUsage(v.ImagesDir)
	}
	return out
}
