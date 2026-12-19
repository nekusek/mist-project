package multicast

import (
	"bytes"
	"context"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/ws"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func TestProgress(t *testing.T) {
	o := &output{}
	for _, p := range []string{"New connection from 127.0.0.1\nStarting transfer: 1\nbytes=  2 ", "831 920  re-xmits=0000007 (0.0%)\rbytes=3"} {
		o.Write([]byte(p))
	}
	s := o.snapshot()
	if !s.started || s.clients != 1 || s.sent != 2831920 || s.retries == nil || *s.retries != 7 {
		t.Fatal(s)
	}
}
func TestUDPcast(t *testing.T) {
	if _, err := exec.LookPath("udp-sender"); err != nil {
		t.Skip(err)
	}
	if _, err := exec.LookPath("udp-receiver"); err != nil {
		t.Skip(err)
	}
	dir := t.TempDir()
	store, e := db.Open(filepath.Join(dir, "db"))
	if e != nil {
		t.Fatal(e)
	}
	defer store.Close()
	st, e := storage.New(dir, dir)
	if e != nil {
		t.Fatal(e)
	}
	m := NewManager(store, st, ws.NewHub(), 19040)
	data := bytes.Repeat([]byte("test stream"), 12345)
	path := filepath.Join(dir, "stream")
	if e = os.WriteFile(path, data, 0600); e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	ms := &models.MulticastSession{Port: 19040, TTL: 1, InterfaceName: "lo", MaxWaitSec: 5, McastAddr: "239.10.10.10"}
	receiver := exec.CommandContext(ctx, "udp-receiver", "--interface", "lo", "--portbase", "19040", "--mcast-rdv-address", ms.McastAddr, "--nokbd", "--start-timeout", "7")
	var got bytes.Buffer
	receiver.Stdout = &got
	if e = receiver.Start(); e != nil {
		t.Fatal(e)
	}
	var stat transfer
	e = m.send(ctx, ms, path, 1, func(s transfer) { stat = s })
	if e != nil {
		cancel()
	}
	if e2 := receiver.Wait(); e != nil || e2 != nil || !bytes.Equal(got.Bytes(), data) || stat.sent == 0 {
		t.Fatalf("send %v receive %v bytes %d stats %+v", e, e2, got.Len(), stat)
	}
}
