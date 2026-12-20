package storage

import (
	"errors"
	"fmt"
	"github.com/mist-project/mist/internal/models"
	"io"
	"maps"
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
	m.volumesMu.RLock()
	v := m.volumes[name]
	m.volumesMu.RUnlock()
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
	m.volumesMu.RLock()
	volumes := maps.Clone(m.volumes)
	m.volumesMu.RUnlock()
	for name, v := range volumes {
		if _, err := m.Volume(name); err != nil {
			out[name] = models.DiskUsage{Path: v.ImagesDir}
			continue
		}
		out[name] = GetDiskUsage(v.ImagesDir)
	}
	return out
}

// Attach reserves an existing empty directory. The caller restricts allowed
// parent directories. Never create a missing mount or adopt another volume.
func (m *Manager) Attach(name, dir string, persist func(string, string) error) error {
	m.volumesMu.Lock()
	defer m.volumesMu.Unlock()
	if !ValidSlug(name) || name == "default" || m.volumes[name] != nil {
		return errors.New("Invalid or duplicate storage name")
	}
	real, err := filepath.EvalSymlinks(dir)
	if err != nil || !filepath.IsAbs(dir) || real != dir || dir != filepath.Clean(dir) || dir == "/" {
		return errors.New("Choose an existing directory without symbolic links")
	}
	overlaps := func(other string) bool {
		if path, e := filepath.EvalSymlinks(other); e == nil {
			other = path
		}
		return dir == other || strings.HasPrefix(dir, other+"/") || strings.HasPrefix(other, dir+"/")
	}
	if overlaps(m.ImagesDir) || overlaps(m.TFTPDir) {
		return errors.New("Storage locations cannot overlap")
	}
	for _, v := range m.volumes {
		if overlaps(v.ImagesDir) {
			return errors.New("Storage locations cannot overlap")
		}
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return errors.New("Cannot open storage directory")
	}
	defer root.Close()
	folder, err := root.Open(".")
	if err != nil {
		return errors.New("Cannot open storage directory")
	}
	defer folder.Close()
	entries, err := folder.ReadDir(2)
	if err != nil && !errors.Is(err, io.EOF) {
		return errors.New("Cannot read storage directory")
	}
	for _, entry := range entries {
		if entry.Name() != "lost+found" || !entry.IsDir() {
			return errors.New("Use an empty storage directory")
		}
	}
	const marker = ".mist-volume"
	file, err := root.OpenFile(marker, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return errors.New("Cannot write storage marker")
	}
	committed := false
	defer func() {
		if !committed {
			_ = root.Remove(marker)
		}
	}()
	_, err = file.WriteString(name + "\n")
	if err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err != nil || closeErr != nil {
		return errors.New("Cannot write storage marker")
	}
	// Capture finalization needs hard links on this filesystem.
	if err = root.Link(marker, ".mist-link-test"); err != nil {
		return errors.New("Storage must support hard links")
	}
	if err = root.Remove(".mist-link-test"); err != nil {
		return errors.New("Cannot remove storage test file")
	}
	if err = persist(name, dir); err != nil {
		return errors.New("Could not save storage configuration")
	}
	committed = true
	if m.volumes == nil {
		m.volumes = make(map[string]*Manager)
	}
	m.volumes[name] = &Manager{ImagesDir: dir, TFTPDir: m.TFTPDir, verified: make(map[string]fileStamp)}
	return nil
}
