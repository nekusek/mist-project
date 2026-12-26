package storage

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func BenchmarkColdDigest(b *testing.B) {
	const size = 128 << 20
	dir := b.TempDir()
	path := filepath.Join(dir, "p1.partclone.zst")
	if err := os.WriteFile(path, make([]byte, size), 0600); err != nil {
		b.Fatal(err)
	}
	for _, tc := range []struct {
		name    string
		clients int
	}{{"one", 1}, {"group8", 8}} {
		b.Run(tc.name, func(b *testing.B) {
			b.SetBytes(size)
			b.ReportAllocs()
			for b.Loop() {
				m := &Manager{verified: make(map[string]fileStamp)}
				start := make(chan struct{})
				var wg sync.WaitGroup
				for range tc.clients {
					wg.Go(func() {
						<-start
						if _, err := m.digest(context.Background(), path, size, false); err != nil {
							b.Error(err)
						}
					})
				}
				close(start)
				wg.Wait()
			}
		})
	}
}

func TestVerifyConcurrentAndRefresh(t *testing.T) {
	m, err := New(t.TempDir(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(m.ImagesDir, "p1.partclone.zst")
	data := make([]byte, 2<<20+7)
	if err = os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	size := int64(len(data))
	want := fmt.Sprintf("%x", sha256.Sum256(data))
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			got, err := m.digest(t.Context(), path, size, false)
			if err != nil || got != want {
				t.Errorf("digest %s: %v", got, err)
			}
		})
	}
	wg.Wait()
	if len(m.verifying) != 0 || len(m.verified) != 1 {
		t.Fatal("invalid cache state")
	}
	if _, err = m.digest(t.Context(), path, size+1, false); err == nil {
		t.Fatal("cache bypassed size check")
	}
	// Manual verification must always read the file, even for an apparently valid stamp.
	stamp := m.verified[path]
	stamp.sum = "stale"
	m.verified[path] = stamp
	if got, err := m.digest(t.Context(), path, size, true); err != nil || got != want {
		t.Fatal("forced verification did not refresh the cache")
	}
	data[0] = 1
	if err = os.WriteFile(path+".new", data, 0600); err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(path+".new", path); err != nil {
		t.Fatal(err)
	}
	if got, err := m.digest(t.Context(), path, size, false); err != nil || got != fmt.Sprintf("%x", sha256.Sum256(data)) {
		t.Fatal("stale digest after replacement")
	}
}

func TestVerifyWaiterCancellation(t *testing.T) {
	m, err := New(t.TempDir(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(m.ImagesDir, "part")
	if err = os.WriteFile(path, []byte("file"), 0600); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	m.verifying = map[string]chan struct{}{path: done}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	if _, err = m.digest(ctx, path, 4, false); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("waiter did not cancel: %v", err)
	}
	if m.verifying[path] != done {
		t.Fatal("cancelled waiter removed active reader")
	}
	// An unrelated image should not be blocked by this path.
	other := filepath.Join(m.ImagesDir, "another")
	if err = os.WriteFile(other, []byte("data"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = m.digest(t.Context(), other, 4, false); err != nil {
		t.Fatal(err)
	}
}
