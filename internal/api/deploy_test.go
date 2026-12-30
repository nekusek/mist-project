package api

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/ws"
)

// Exercise the actual TCP response writer, including the task authorization path.
func deployFixture(t testing.TB, data []byte, tls bool) (*http.Client, *http.Request) {
	t.Helper()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	dir := t.TempDir()
	store, err := db.Open(filepath.Join(dir, "db"))
	check(err)
	t.Cleanup(func() { store.Close() })
	volume, err := storage.New(filepath.Join(dir, "images"), filepath.Join(dir, "tftp"))
	check(err)
	host, err := store.CreateHost(&models.Host{Name: "pc", PrimaryMAC: "52:54:00:11:44:55", Enabled: true})
	check(err)
	img, err := store.CreateImage(&models.Image{IsEnabled: true, Name: "disk"})
	check(err)
	task, err := store.CreateTask("deploy", host.ID, nil, img.ID, nil)
	check(err)
	task, err = store.Claim(task.ID, host.ID)
	check(err)
	_, err = volume.SaveStreamFile(img.Slug, "p1.partclone.zst", bytes.NewReader(data), nil)
	check(err)
	s := &Server{store: store, storage: volume, hub: ws.NewHub()}
	server := httptest.NewUnstartedServer(s.Router())
	if tls {
		server.StartTLS()
	} else {
		server.Start()
	}
	t.Cleanup(server.Close)
	req, err := http.NewRequest("GET", server.URL+"/api/v1/stream/deploy/disk/p1.partclone.zst", nil)
	check(err)
	req.Header.Set("X-Mist-Task-Token", task.Token)
	return server.Client(), req
}

func BenchmarkDeployHTTP(b *testing.B) {
	const size = 128 << 20
	client, req := deployFixture(b, make([]byte, size), false)
	b.SetBytes(size)
	b.ReportAllocs()
	for b.Loop() {
		res, err := client.Do(req)
		if err != nil {
			b.Fatal(err)
		}
		n, err := io.Copy(io.Discard, res.Body)
		res.Body.Close()
		if err != nil || n != size || res.StatusCode != 200 {
			b.Fatal(n, err, res.StatusCode)
		}
	}
}

func TestDeployContents(t *testing.T) {
	// Cross multiple progress boundaries with a partial final block.
	data := make([]byte, 2<<20+113)
	for i := range data {
		data[i] = byte(i*31 + i/8191)
	}
	for _, tls := range []bool{false, true} {
		client, req := deployFixture(t, data, tls)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != 200 || res.ContentLength != int64(len(data)) || !bytes.Equal(data, got) {
			t.Fatalf("TLS=%v status=%d length=%d error=%v", tls, res.StatusCode, len(got), err)
		}
		req.Header.Del("X-Mist-Task-Token")
		res, err = client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 401 {
			t.Fatalf("missing token: status=%d", res.StatusCode)
		}
	}
}

func TestDeployStopsAtCheckpoint(t *testing.T) {
	f, err := os.CreateTemp(t.TempDir(), "partition")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err = f.Truncate(1 << 20); err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/", nil)
	streamDeploy(req, w, f, 1<<20, func(sent int64) bool { return false })
	if w.Body.Len() != 256<<10 {
		t.Fatalf("sent %d bytes after stop", w.Body.Len())
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	w = httptest.NewRecorder()
	streamDeploy(req.WithContext(ctx), w, f, 1<<20, func(int64) bool { t.Fatal("cancelled stream advanced"); return false })
	if w.Body.Len() != 0 {
		t.Fatal("sent bytes after cancellation")
	}
}
