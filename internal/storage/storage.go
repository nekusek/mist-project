package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sync"

	"github.com/mist-project/mist/internal/models"
)

type Manager struct {
	volumesMu sync.RWMutex
	volumes   map[string]*Manager
	ImagesDir string
	TFTPDir   string
	verifyMu  sync.Mutex
	verified  map[string]fileStamp
	verifying map[string]chan struct{}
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
		TFTPDir:   tftpDir, verified: make(map[string]fileStamp),
	}, nil
}

var validName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$`)
var validPart = regexp.MustCompile(`^p[1-9][0-9]{0,3}\.partclone\.zst$`)

func ValidSlug(name string) bool { return validName.MatchString(name) }
func StreamName(name string) bool {
	return validPart.MatchString(name) || name == "partition_table.sfdisk" || name == "mbr_backup.bin"
}
func Generation(img *models.Image) string {
	if img.Manifest != nil && img.Manifest.Generation > 0 {
		return CaptureDir(img.ID, img.Manifest.Generation)
	}
	return img.Slug
}
func CaptureDir(imageID, taskID int64) string { return fmt.Sprintf(".mist-%d-%d", imageID, taskID) }

var internalDir = regexp.MustCompile(`^\.mist-[0-9]+-[0-9]+$`)

func safePath(p string) (string, error) {
	info, err := os.Lstat(p)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if err != nil {
		return "", err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return "", errors.New("symlink not allowed")
	}
	return p, nil
}
func (m *Manager) ImageDir(slug string) (string, error) {
	if !ValidSlug(slug) && !internalDir.MatchString(slug) {
		return "", errors.New("invalid image slug")
	}
	return safePath(filepath.Join(m.ImagesDir, slug))
}

func (m *Manager) ImageFilePath(slug, fileName string) (string, error) {
	dir, err := m.ImageDir(slug)
	if err != nil {
		return "", err
	}
	if !validName.MatchString(fileName) {
		return "", errors.New("invalid file name")
	}
	return safePath(filepath.Join(dir, fileName))
}

func (m *Manager) SaveStreamFile(slug, fileName string, r io.Reader, onProgress func(written int64) error) (int64, error) {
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
	f, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return 0, err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	buf := make([]byte, 256*1024)
	var written int64
	for {
		n, readErr := r.Read(buf)
		if n > 0 {
			wn, writeErr := f.Write(buf[:n])
			written += int64(wn)
			if writeErr != nil {
				_ = f.Close()

				return written, writeErr
			}
			if onProgress != nil {
				if err := onProgress(written); err != nil {
					return written, err
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			_ = f.Close()

			return written, readErr
		}
	}
	if err := f.Sync(); err != nil {
		return written, err
	}
	if err := f.Close(); err != nil {
		return written, err
	}
	if err := os.Link(f.Name(), dstPath); err != nil {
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
	f, err := os.OpenFile(filepath.Join(dir, "manifest.json"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	if _, err = f.Write(data); err != nil {
		return err
	}
	return f.Sync()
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

type fileStamp struct {
	info os.FileInfo
	sum  string
}

func sameVersion(a, b os.FileInfo) bool {
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}

// Multiple hosts can request the same image just after a restart. Only one
// reader hashes a given path. Waiters re-stat it, so they check their own
// size and never inherit another host's cancellation or a stale digest.
func (m *Manager) digest(ctx context.Context, path string, size int64, force bool) (string, error) {
	for {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		info, err := os.Lstat(path)
		if err != nil {
			return "", err
		}
		if !info.Mode().IsRegular() || info.Size() <= 0 || (size > 0 && info.Size() != size) {
			return "", fmt.Errorf("invalid size or file type: %s", filepath.Base(path))
		}
		m.verifyMu.Lock()
		if done := m.verifying[path]; done != nil {
			m.verifyMu.Unlock()
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-done:
				continue
			}
		}
		if stamp, ok := m.verified[path]; !force && ok && sameVersion(info, stamp.info) {
			m.verifyMu.Unlock()
			return stamp.sum, nil
		}
		if m.verifying == nil {
			m.verifying = make(map[string]chan struct{})
		}
		done := make(chan struct{})
		m.verifying[path] = done
		delete(m.verified, path)
		m.verifyMu.Unlock()

		sum, err := hashFile(ctx, path, info)
		m.verifyMu.Lock()
		if err == nil {
			m.verified[path] = fileStamp{info, sum}
		}
		delete(m.verifying, path)
		close(done)
		m.verifyMu.Unlock()
		return sum, err
	}
}

func hashFile(ctx context.Context, path string, info os.FileInfo) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	opened, err := f.Stat()
	if err != nil {
		return "", err
	}
	if !sameVersion(info, opened) {
		return "", errors.New("image file changed before verification")
	}
	h := sha256.New()
	buf := make([]byte, min(info.Size(), 256<<10))
	for remaining := info.Size(); remaining > 0; {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		block := buf[:min(int64(len(buf)), remaining)]
		if _, err := io.ReadFull(f, block); err != nil {
			return "", err
		}
		h.Write(block)
		remaining -= int64(len(block))
	}
	after, err := os.Lstat(path)
	if err != nil {
		return "", err
	}
	if !sameVersion(info, after) {
		return "", errors.New("image file changed during verification")
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func (m *Manager) Validate(ctx context.Context, dir string, manifest *models.ImageManifest, capture, force bool) error {
	if manifest == nil || manifest.SchemaVersion != 1 || manifest.Compression != "zstd" || manifest.DiskSizeBytes <= 0 || len(manifest.Partitions) == 0 || len(manifest.Partitions) > 256 ||
		(manifest.DiskLayout != "gpt" && manifest.DiskLayout != "mbr") {
		return errors.New("invalid or missing Mist disk manifest")
	}
	if n := manifest.PartitionNumber; n != 0 && (n < 1 || n > 128 || len(manifest.Partitions) != 1 || manifest.Partitions[0].Number != n) {
		return errors.New("invalid partition selection")
	}
	if capture {
		manifest.SHA256 = make(map[string]string)
	}
	files := map[string]int64{"partition_table.sfdisk": 0}
	if manifest.DiskLayout == "mbr" {
		files["mbr_backup.bin"] = 1 << 20
	}
	remaining := manifest.DiskSizeBytes
	for _, p := range manifest.Partitions {
		if _, ok := files[p.FileName]; ok || p.Number < 1 || p.Number > 4096 || p.FileName != fmt.Sprintf("p%d.partclone.zst", p.Number) || p.SizeBytes < 1 || p.SizeBytes > remaining || p.CompressedBytes < 1 {
			return fmt.Errorf("invalid partition %d", p.Number)
		}
		remaining -= p.SizeBytes
		files[p.FileName] = p.CompressedBytes
	}
	for name, size := range files {
		path, err := m.ImageFilePath(dir, name)
		if err != nil {
			return err
		}
		sum, err := m.digest(ctx, path, size, force)
		if err != nil {
			return err
		}
		if capture {
			manifest.SHA256[name] = sum
		} else if (manifest.Generation > 0 || len(manifest.SHA256) > 0) && manifest.SHA256[name] != sum {
			return fmt.Errorf("SHA256 mismatch: %s", name)
		}
	}
	return nil
}

func (m *Manager) VerifiedManifest(ctx context.Context, img *models.Image, force bool) (*models.ImageManifest, error) {
	volume, e := m.Volume(img.Volume)
	if e != nil {
		return nil, e
	}
	dir := Generation(img)
	manifest := img.Manifest
	if manifest == nil {
		var err error
		manifest, err = volume.LoadManifest(dir)
		if err != nil {
			return nil, err
		}
	}
	if manifest.PartitionNumber != img.PartitionNumber {
		return nil, errors.New("image scope mismatch")
	}
	if err := volume.Validate(ctx, dir, manifest, false, force); err != nil {
		return nil, err
	}
	return manifest, nil
}
