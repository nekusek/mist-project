package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/mist-project/mist/internal/config"
	"github.com/mist-project/mist/internal/db"
	"golang.org/x/mod/semver"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/mist-project/mist/internal/sysinit"
)

type ReleaseInfo struct {
	CurrentVersion  string `json:"current_version"`
	LatestVersion   string `json:"latest_version"`
	UpdateAvailable bool   `json:"update_available"`
	ReleaseURL      string `json:"release_url"`
	ReleaseNotes    string `json:"release_notes"`
	PublishedAt     string `json:"published_at"`
}

type ghRelease struct {
	TagName     string `json:"tag_name"`
	HTMLURL     string `json:"html_url"`
	Body        string `json:"body"`
	PublishedAt string `json:"published_at"`
	Assets      []struct {
		Name               string `json:"name"`
		Digest             string `json:"digest"`
		BrowserDownloadURL string `json:"browser_download_url"`
	} `json:"assets"`
}

type Service struct {
	Repo           string
	CurrentVersion string
	HTTPClient     *http.Client
	mu             sync.Mutex
	progress       string
	executable     func() (string, error)
	restart        func(string) error
	preflight      func(string, string, string, string) error
}

func New(repo, currentVersion string) *Service {
	if repo == "" {
		repo = "nekusek/mist-project"
	}
	if currentVersion == "" {
		currentVersion = "dev"
	}
	return &Service{
		Repo:           repo,
		CurrentVersion: currentVersion,
		HTTPClient: &http.Client{Timeout: 5 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > 5 || req.URL.Scheme != "https" || (req.URL.Host != "github.com" && req.URL.Host != "release-assets.githubusercontent.com" && req.URL.Host != "objects.githubusercontent.com") {
				return errors.New("untrusted redirect")
			}
			return nil
		}},
		executable: os.Executable, restart: sysinit.RestartService, preflight: validateBuild,
	}
}

func (s *Service) Check() (*ReleaseInfo, error) {
	rel, err := s.fetchLatest()
	if err != nil {
		return nil, err
	}
	available := s.newer(rel.TagName)
	return &ReleaseInfo{
		CurrentVersion:  s.CurrentVersion,
		LatestVersion:   rel.TagName,
		UpdateAvailable: available,
		ReleaseURL:      rel.HTMLURL,
		ReleaseNotes:    rel.Body,
		PublishedAt:     rel.PublishedAt,
	}, nil
}

func (s *Service) fetchLatest() (*ghRelease, error) {
	if !regexp.MustCompile("^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+$").MatchString(s.Repo) {
		return nil, errors.New("invalid GitHub repository")
	}
	url := fmt.Sprintf("https://api.github.com/repos/%s/releases/latest", s.Repo)
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "mist-server/"+s.CurrentVersion)

	ctx, cancel := context.WithTimeout(req.Context(), 15*time.Second)
	defer cancel()
	resp, err := s.HTTPClient.Do(req.WithContext(ctx))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("github api returned status %d", resp.StatusCode)
	}

	var rel ghRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&rel); err != nil {
		return nil, err
	}
	if !semver.IsValid(rel.TagName) || semver.Canonical(rel.TagName) != rel.TagName || semver.Prerelease(rel.TagName) != "" || rel.HTMLURL != "https://github.com/"+s.Repo+"/releases/tag/"+rel.TagName {
		return nil, errors.New("unexpected release version or origin")
	}
	return &rel, nil
}

func (s *Service) newer(v string) bool {
	return semver.IsValid(s.CurrentVersion) && semver.Compare(v, s.CurrentVersion) > 0
}
func (s *Service) report(step string) { s.mu.Lock(); s.progress = step; s.mu.Unlock() }
func (s *Service) Progress() string   { s.mu.Lock(); defer s.mu.Unlock(); return s.progress }

func (s *Service) download(rel *ghRelease, name, dest, expected string) error {
	url := "https://github.com/" + s.Repo + "/releases/download/" + rel.TagName + "/" + name
	digest := ""
	for _, a := range rel.Assets {
		if a.Name == name && a.BrowserDownloadURL == url {
			digest = strings.TrimPrefix(a.Digest, "sha256:")
		}
	}
	if len(digest) != 64 || expected != "" && digest != expected {
		return fmt.Errorf("%s missing or unexpected release origin/digest", name)
	}
	resp, err := s.HTTPClient.Get(url)
	if err != nil {
		return fmt.Errorf("download failed for %s", name)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s HTTP %d", name, resp.StatusCode)
	}
	f, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	h := sha256.New()
	var limit int64 = 1 << 30
	if name == "checksums.txt" {
		limit = 1 << 20
	}
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(resp.Body, limit+1))
	closeErr := f.Close()
	if err != nil || closeErr != nil || n == 0 || n > limit || hex.EncodeToString(h.Sum(nil)) != digest {
		return fmt.Errorf("%s size, write or SHA256 check failed", name)
	}
	return nil
}

func copyFile(src, dst string, mode os.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.CreateTemp(filepath.Dir(dst), ".mist-update-*")
	if err != nil {
		return err
	}
	defer os.Remove(out.Name())
	defer out.Close()
	if _, err = io.Copy(out, in); err != nil {
		return err
	}
	if err = out.Chmod(mode); err != nil {
		return err
	}
	if err = out.Sync(); err != nil {
		return err
	}
	if err = out.Close(); err != nil {
		return err
	}
	return os.Rename(out.Name(), dst)
}
func validateBuild(binary, path, dbCopy, version string) error {
	if err := os.Chmod(binary, 0700); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	output, err := exec.CommandContext(ctx, binary, "version").Output()
	if err != nil || strings.TrimSpace(string(output)) != version {
		return errors.New("release executable version mismatch")
	}
	if err = exec.CommandContext(ctx, binary, "-config", path, "preflight", dbCopy).Run(); err != nil {
		return fmt.Errorf("configuration or migration check failed: %w", err)
	}
	return nil
}

func (s *Service) Apply(cfg *config.Config, store *db.Store) (info *ReleaseInfo, err error) {
	rel, err := s.fetchLatest()
	if err != nil {
		return nil, err
	}
	if !s.newer(rel.TagName) {
		return nil, errors.New("only upgrades between versioned builds are allowed")
	}
	if err = store.LockUpdate(rel.TagName); err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			s.report("Installation stopped")
			err = errors.Join(err, store.FinishUpdate(rel.TagName))
		}
	}()
	exe, err := s.executable()
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp(cfg.DataDir, ".stage-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	s.report("Checking release metadata and digests")
	sumPath := filepath.Join(dir, "checksums.txt")
	if err = s.download(rel, "checksums.txt", sumPath, ""); err != nil {
		return nil, err
	}
	sums, err := os.ReadFile(sumPath)
	if err != nil {
		return nil, err
	}
	hashes := map[string]string{}
	for _, line := range strings.Split(string(sums), "\n") {
		f := strings.Fields(line)
		if len(f) == 2 {
			name := strings.TrimPrefix(f[1], "*")
			if hashes[name] != "" {
				return nil, errors.New("duplicate checksum")
			}
			hashes[name] = f[0]
		}
	}
	server := "mist-server-" + runtime.GOOS + "-" + runtime.GOARCH
	names := []string{"snponly.efi", "ipxe.efi", "undionly.kpxe", "vmlinuz-mist", "initramfs-mist.cpio.zst", server}
	paths := map[string]string{server: exe}
	for i, name := range names {
		if name != server {
			paths[name] = filepath.Join(cfg.TFTPDir, name)
		}
		if hashes[name] == "" {
			return nil, fmt.Errorf("missing SHA256 for %s", name)
		}
		s.report(fmt.Sprintf("Downloading %d/%d · %s", i+1, len(names), name))
		if err = s.download(rel, name, filepath.Join(dir, name), hashes[name]); err != nil {
			return nil, err
		}
	}
	s.report("Saving database, configuration and boot files")
	backup, err := os.MkdirTemp(cfg.DataDir, "backup-"+time.Now().UTC().Format("20060102-150405")+"-")
	if err != nil {
		return nil, err
	}
	for _, name := range names {
		if err = copyFile(paths[name], filepath.Join(backup, name), 0600); err != nil {
			return nil, err
		}
	}
	if err = copyFile(cfg.ConfigFile, filepath.Join(backup, "config.json"), 0600); err != nil {
		return nil, err
	}
	if err = copyFile(filepath.Join(cfg.TFTPDir, "mist.ipxe"), filepath.Join(backup, "mist.ipxe"), 0600); err != nil {
		return nil, err
	}
	database := filepath.Join(backup, "mist.db")
	if err = store.Backup(database); err != nil {
		return nil, err
	}
	trial := filepath.Join(dir, "test.db")
	if err = copyFile(database, trial, 0600); err != nil {
		return nil, err
	}
	s.report("Testing schema migrations on a copy")
	if err = s.preflight(filepath.Join(dir, server), cfg.ConfigFile, trial, rel.TagName); err != nil {
		return nil, err
	}
	mode := func(name string) os.FileMode {
		if name == server {
			return 0755
		}
		return 0644
	}
	var installed []string
	defer func() {
		if err != nil {
			for i := len(installed) - 1; i >= 0; i-- {
				name := installed[i]
				err = errors.Join(err, copyFile(filepath.Join(backup, name), paths[name], mode(name)))
			}
			err = fmt.Errorf("installation failed, backup at %s: %w", backup, err)
		}
	}()
	s.report("Installing files")
	for _, name := range names {
		if err = copyFile(filepath.Join(dir, name), paths[name], mode(name)); err != nil {
			return nil, err
		}
		installed = append(installed, name)
	}
	s.report("Requesting service restart")
	if err = s.restart("mist"); err != nil {
		return nil, err
	}
	return &ReleaseInfo{CurrentVersion: s.CurrentVersion, LatestVersion: rel.TagName, ReleaseURL: rel.HTMLURL, PublishedAt: rel.PublishedAt}, nil
}
