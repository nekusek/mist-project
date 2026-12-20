package storage

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestAttachVolume(t *testing.T) {
	m, err := New(t.TempDir(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	link := filepath.Join(t.TempDir(), "alias")
	if err = os.Symlink(dir, link); err != nil {
		t.Fatal(err)
	}
	occupied := t.TempDir()
	if err = os.WriteFile(filepath.Join(occupied, "data"), []byte("existing"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{link, occupied, filepath.Join(dir, "missing"), m.ImagesDir, m.TFTPDir} {
		if m.Attach("extra", path, func(string, string) error { t.Fatal("attempt to persist invalid storage"); return nil }) == nil {
			t.Fatalf("accepted %q", path)
		}
	}
	if m.Attach("extra", dir, func(string, string) error { return errors.New("read only") }) == nil {
		t.Fatal("ignored config error")
	}
	if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
		t.Fatal("failed attachment left files")
	}
	paths := map[string]string{}
	persist := func(name, location string) error { paths[name] = location; return nil }
	if err = m.Attach("extra", dir, persist); err != nil {
		t.Fatal(err)
	}
	if m.Attach("extra", t.TempDir(), persist) == nil {
		t.Fatal("duplicate name allowed")
	}
	if m.Usage()["extra"].Path != dir {
		t.Fatal("missing at runtime")
	}
	after, err := New(m.ImagesDir, m.TFTPDir)
	if err != nil {
		t.Fatal(err)
	}
	if err = after.ConfigureVolumes(paths); err != nil {
		t.Fatal(err)
	}
	if _, err = after.Volume("extra"); err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(filepath.Join(dir, ".mist-volume"), filepath.Join(dir, "unmounted")); err != nil {
		t.Fatal(err)
	}
	if _, err = after.Volume("extra"); err == nil {
		t.Fatal("missing marker accepted")
	}
}
