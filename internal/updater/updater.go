package updater

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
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
		BrowserDownloadURL string `json:"browser_download_url"`
	} `json:"assets"`
}

type Service struct {
	Repo           string
	CurrentVersion string
	HTTPClient     *http.Client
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
		HTTPClient:     &http.Client{Timeout: 60 * time.Second},
	}
}

func (s *Service) Check() (*ReleaseInfo, error) {
	rel, err := s.fetchLatest()
	if err != nil {
		return nil, err
	}
	available := rel.TagName != "" && rel.TagName != s.CurrentVersion && s.CurrentVersion != "dev"
	if s.CurrentVersion == "dev" && rel.TagName != "" {
		available = false
	}
	return &ReleaseInfo{
		CurrentVersion:  s.CurrentVersion,
		LatestVersion:   rel.TagName,
		UpdateAvailable: available,
		ReleaseURL:      rel.HTMLURL,
		ReleaseNotes:    rel.Body,
		PublishedAt:     rel.PublishedAt,
	}, nil
}

func (s *Service) Apply() (*ReleaseInfo, error) {
	rel, err := s.fetchLatest()
	if err != nil {
		return nil, err
	}
	assetName := fmt.Sprintf("mist-server-%s-%s", runtime.GOOS, runtime.GOARCH)

	var binURL, sumURL string
	for _, a := range rel.Assets {
		if a.Name == assetName {
			binURL = a.BrowserDownloadURL
		}
		if a.Name == "checksums.txt" {
			sumURL = a.BrowserDownloadURL
		}
	}
	if binURL == "" || sumURL == "" {
		return nil, fmt.Errorf("release %s missing %s or checksums.txt", rel.TagName, assetName)
	}

	expectedHash, err := s.fetchExpectedHash(sumURL, assetName)
	if err != nil {
		return nil, err
	}

	exePath, err := os.Executable()
	if err != nil {
		return nil, err
	}
	exePath, err = filepath.EvalSymlinks(exePath)
	if err != nil {
		return nil, err
	}

	tmpPath := exePath + ".new"
	if err := s.downloadVerified(binURL, tmpPath, expectedHash); err != nil {
		_ = os.Remove(tmpPath)
		return nil, err
	}
	if err := os.Chmod(tmpPath, 0o755); err != nil {
		_ = os.Remove(tmpPath)
		return nil, err
	}
	if err := os.Rename(tmpPath, exePath); err != nil {
		_ = os.Remove(tmpPath)
		return nil, err
	}

	_ = sysinit.RestartService("mist")

	return &ReleaseInfo{
		CurrentVersion:  s.CurrentVersion,
		LatestVersion:   rel.TagName,
		UpdateAvailable: false,
		ReleaseURL:      rel.HTMLURL,
		PublishedAt:     rel.PublishedAt,
	}, nil
}

func (s *Service) fetchLatest() (*ghRelease, error) {
	url := fmt.Sprintf("https://api.github.com/repos/%s/releases/latest", s.Repo)
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "mist-server/"+s.CurrentVersion)

	resp, err := s.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("github api returned status %d", resp.StatusCode)
	}

	var rel ghRelease
	if err := json.NewDecoder(resp.Body).Decode(&rel); err != nil {
		return nil, err
	}
	return &rel, nil
}

func (s *Service) fetchExpectedHash(sumURL, targetAsset string) (string, error) {
	resp, err := s.HTTPClient.Get(sumURL)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("checksum download failed: %d", resp.StatusCode)
	}

	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) == 2 && strings.TrimPrefix(fields[1], "*") == targetAsset {
			return strings.ToLower(fields[0]), nil
		}
	}
	return "", fmt.Errorf("checksum for %s not found", targetAsset)
}

func (s *Service) downloadVerified(binURL, dstPath, expectedHash string) error {
	resp, err := s.HTTPClient.Get(binURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("binary download failed: %d", resp.StatusCode)
	}

	f, err := os.OpenFile(dstPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	hasher := sha256.New()
	if _, err := io.Copy(io.MultiWriter(f, hasher), resp.Body); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}

	actual := hex.EncodeToString(hasher.Sum(nil))
	if actual != expectedHash {
		return fmt.Errorf("sha256 mismatch: expected %s, got %s", expectedHash, actual)
	}
	return nil
}
