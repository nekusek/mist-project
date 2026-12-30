package updater

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/mist-project/mist/internal/config"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (rt roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return rt(r) }
func TestReleaseTransaction(t *testing.T) {
	dir := t.TempDir()
	cfg := config.Default()
	cfg.DataDir = dir
	cfg.ConfigFile = filepath.Join(dir, "config.json")
	cfg.TFTPDir = filepath.Join(dir, "tftp")
	cfg.DBPath = filepath.Join(dir, "mist.db")
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.Mkdir(cfg.TFTPDir, 0755))
	must(cfg.WriteChain())
	raw, err := json.Marshal(cfg)
	must(err)
	must(os.WriteFile(cfg.ConfigFile, raw, 0600))
	store, err := db.Open(cfg.DBPath)
	must(err)
	defer store.Close()
	host, err := store.CreateHost(&models.Host{Enabled: true, Name: "test", PrimaryMAC: "02:11:22:33:44:55"})
	must(err)
	img, err := store.CreateImage(&models.Image{IsEnabled: true, Name: "test"})
	must(err)
	task, err := store.CreateTask("capture", host.ID, nil, img.ID, nil)
	must(err)
	svc := New("test/mist", "v1.0.0")
	if svc.newer("v0.9.9") || svc.newer("v1.0.0") {
		t.Fatal("downgrade allowed")
	}
	exe := filepath.Join(dir, "mist")
	svc.executable = func() (string, error) { return exe, nil }
	server := "mist-server-" + runtime.GOOS + "-" + runtime.GOARCH
	assets := map[string]string{}
	var list []map[string]string
	release := "https://github.com/test/mist/releases/"
	base := release + "download/v1.1.0/"
	for _, name := range []string{"snponly.efi", "ipxe.efi", "undionly.kpxe", "vmlinuz-mist", "initramfs-mist.cpio.zst", server, "checksums.txt"} {
		if name != "checksums.txt" {
			path := filepath.Join(cfg.TFTPDir, name)
			contents := "new " + name
			if name == server {
				path = exe
				if binary := os.Getenv("MIST_TEST_CANDIDATE"); binary != "" {
					b, e := os.ReadFile(binary)
					must(e)
					contents = string(b)
				} else {
					svc.preflight = func(_, _, copy, _ string) error {
						m, e := db.Open(copy)
						if e != nil {
							return e
						}
						return m.Close()
					}
				}
			}
			must(os.WriteFile(path, []byte("original"), 0600))
			assets[name] = contents
			assets["checksums.txt"] += fmt.Sprintf("%x  %s\n", sha256.Sum256([]byte(contents)), name)
		}
		list = append(list, map[string]string{"name": name, "browser_download_url": base + name, "digest": fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(assets[name])))})
	}
	svc.HTTPClient.Transport = roundTrip(func(req *http.Request) (*http.Response, error) {
		var body string
		if req.URL.Host == "api.github.com" {
			b, e := json.Marshal(map[string]any{"tag_name": "v1.1.0", "html_url": release + "tag/v1.1.0", "assets": list})
			must(e)
			body = string(b)
		} else {
			body = assets[strings.TrimPrefix(req.URL.String(), base)]
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	calls := 0
	svc.restart = func(string) error { calls++; return errors.New("manager unavailable") }
	reject := func() {
		t.Helper()
		if _, e := svc.Apply(cfg, store); e == nil {
			t.Fatal("update accepted")
		}
	}
	reject()
	if calls != 0 {
		t.Fatal("active task ignored")
	}
	must(store.CancelTask(task.ID))
	list[0]["browser_download_url"] = "https://example.invalid/snponly.efi"
	reject()
	list[0]["browser_download_url"] = base + "snponly.efi"
	original := assets["ipxe.efi"]
	assets["ipxe.efi"] += "corrupted"
	reject()
	assets["ipxe.efi"] = original
	if calls != 0 {
		t.Fatal("origin or digest check bypassed")
	}
	reject()
	if calls != 1 {
		t.Fatal("restart was not attempted")
	}
	for _, path := range []string{exe, filepath.Join(cfg.TFTPDir, "snponly.efi")} {
		data, e := os.ReadFile(path)
		must(e)
		if string(data) != "original" {
			t.Fatal("rollback failed")
		}
	}
	svc.restart = func(string) error { return nil }
	_, err = svc.Apply(cfg, store)
	must(err)
	if _, err = store.CreateTask("capture", host.ID, nil, img.ID, nil); err == nil {
		t.Fatal("task admitted before restart")
	}
	must(store.FinishUpdate("v1.1.0"))
	backups, err := filepath.Glob(filepath.Join(dir, "backup-*", "mist.db"))
	must(err)
	if len(backups) != 2 {
		t.Fatal(backups)
	}
	b, err := db.Open(backups[0])
	must(err)
	defer b.Close()
	_, err = b.GetHost(host.ID)
	must(err)
	if b.GetSetting("update_lock", "") != "" {
		t.Fatal("stale lock in snapshot")
	}
}
