package db

import (
	"database/sql"
	"path/filepath"
	"testing"

	"github.com/mist-project/mist/internal/models"
)

func TestOpenAndDualNICLookup(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer store.Close()

	room, err := store.CreateRoom(&models.Room{Name: "Lab 101"})
	if err != nil {
		t.Fatalf("create room: %v", err)
	}

	host, err := store.CreateHost(&models.Host{
		Name:       "z890-pc01",
		RoomID:     &room.ID,
		PrimaryMAC: "AA:BB:CC:DD:EE:01",
		NICs: []models.HostNIC{
			{MACAddress: "AA:BB:CC:DD:EE:01", InterfaceName: "enp3s0", LinkSpeedMbps: 5000, Driver: "r8169", IsPrimary: true, LastCarrier: true},
			{MACAddress: "AA:BB:CC:DD:EE:02", InterfaceName: "enp4s0", LinkSpeedMbps: 1000, Driver: "e1000e", IsPrimary: false, LastCarrier: false},
		},
	})
	if err != nil {
		t.Fatalf("create host: %v", err)
	}

	foundSecondary, err := store.FindHostByMAC("aa-bb-cc-dd-ee-02")
	if err != nil {
		t.Fatalf("lookup secondary MAC: %v", err)
	}
	if foundSecondary.ID != host.ID {
		t.Fatalf("expected host %d, got %d", host.ID, foundSecondary.ID)
	}
	if len(foundSecondary.NICs) != 2 {
		t.Fatalf("expected 2 NICs, got %d", len(foundSecondary.NICs))
	}
}

func TestTaskAndInventoryGuards(t *testing.T) {
	path := filepath.Join(t.TempDir(), "mist.db")
	s, e := Open(path)
	if e != nil {
		t.Fatal(e)
	}
	h, e := s.CreateHost(&models.Host{Enabled: true, PrimaryMAC: "02-01-02-03-04-05", Name: "first", NICs: []models.HostNIC{{MACAddress: "02:11:12:13:14:15"}}})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.CreateHost(&models.Host{Enabled: true, Name: "conflict", PrimaryMAC: "02:11:12:13:14:15"}); e == nil {
		t.Fatal("second owner")
	}
	if hs, e := s.ListHosts(nil); e != nil || len(hs) != 1 {
		t.Fatal("partial insert", hs, e)
	}
	img, e := s.CreateImage(&models.Image{IsEnabled: true, Name: "Windows"})
	if e != nil {
		t.Fatal(e)
	}
	task, e := s.CreateTask("capture", h.ID, nil, img.ID, nil)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.Claim(task.ID, h.ID+1); e == nil {
		t.Fatal("wrong host")
	}
	task, e = s.Claim(task.ID, h.ID)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.Claim(task.ID, h.ID); e == nil {
		t.Fatal("duplicate claim")
	}
	if e = s.DeleteImage(img.ID); e == nil {
		t.Fatal("busy image")
	}
	if e = s.CancelTask(task.ID); e != nil {
		t.Fatal(e)
	}
	if err := s.CancelTask(task.ID); err != sql.ErrNoRows {
		t.Fatal("cancelling a closed task must report a conflict", err)
	}
	if err := s.UpdateTaskProgress(task.ID, "active", 20, 0, 0, 0, 0, "", "", ""); err != sql.ErrNoRows {
		t.Fatalf("late progress after cancellation: %v", err)
	}
	if _, e = s.GetTaskByToken(task.Token); e == nil {
		t.Fatal("revived cancelled task")
	}
	if _, e = s.CreateMulticastSession(&models.MulticastSession{ImageID: img.ID}, []int64{h.ID, h.ID}); e == nil {
		t.Fatal("duplicate session member")
	}
	if v, _ := s.ListMulticastSessions(1); len(v) > 0 {
		t.Fatal("partial multicast")
	}
	s.Close()
	s, e = Open(path)
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	if v, e := s.GetTask(task.ID); e != nil || v.Status != "cancelled" {
		t.Fatal("reopen", e)
	}
}

func TestMigrationFromV2(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	sqlDB, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for i, name := range []string{"001_init.sql", "002_fog_features.sql"} {
		data, e := migrationsFS.ReadFile("migrations/" + name)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = sqlDB.Exec(string(data)); e != nil {
			t.Fatal(e)
		}
		if _, e = sqlDB.Exec("INSERT INTO schema_migrations(version) VALUES (?)", i+1); e != nil {
			t.Fatal(e)
		}
	}
	if _, err = sqlDB.Exec("INSERT INTO hosts(name,primary_mac,notes) VALUES ('old','02:aa:bb:cc:dd:ee','keep')"); err != nil {
		t.Fatal(err)
	}
	sqlDB.Close()
	s, e := Open(path)
	if e != nil {
		t.Fatal(e)
	}
	defer s.Close()
	h, e := s.GetHost(1)
	if e != nil || h.Notes != "keep" {
		t.Fatal(h, e)
	}
}

func TestCheckLabUpdate(t *testing.T) {
	dir := t.TempDir()
	path, backup := filepath.Join(dir, "live.db"), filepath.Join(dir, "copy.db")
	if CheckLabUpdate(path, "") == nil {
		t.Fatal("missing database accepted")
	}
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err = s.LockUpdate("busy"); err != nil {
		t.Fatal(err)
	}
	if CheckLabUpdate(path, "") == nil {
		t.Fatal("concurrent update allowed")
	}
	if err = s.FinishUpdate("busy"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CreateHost(&models.Host{Name: "test", PrimaryMAC: "02:00:00:00:00:12", Enabled: true}); err != nil {
		t.Fatal(err)
	}
	if err = CheckLabUpdate(path, backup); err != nil {
		t.Fatal(err)
	}
	copied, err := Open(backup)
	if err != nil {
		t.Fatal(err)
	}
	defer copied.Close()
	if _, err = copied.FindHostByMAC("02:00:00:00:00:12"); err != nil {
		t.Fatal(err)
	}
}

func TestHostGroupMembership(t *testing.T) {
	path := filepath.Join(t.TempDir(), "groups.db")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	first, err := store.CreateHost(&models.Host{Enabled: true, Name: "PC1", PrimaryMAC: "52:54:00:11:44:55"})
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.CreateHost(&models.Host{Enabled: true, Name: "PC2", PrimaryMAC: "52:54:00:11:44:56"})
	if err != nil {
		t.Fatal(err)
	}
	group, err := store.SaveHostGroup(0, " Window ", []int64{second.ID, first.ID})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.SaveHostGroup(group.ID, "Changed", []int64{first.ID, -1}); err == nil {
		t.Fatal("invalid host accepted")
	}
	if _, err = store.SaveHostGroup(0, "window", []int64{first.ID}); err == nil {
		t.Fatal("duplicate name accepted")
	}
	if _, err = store.SaveHostGroup(0, "Back", []int64{first.ID}); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	groups, err := store.ListHostGroups()
	if err != nil || len(groups) != 2 || groups[1].Name != "Window" || len(groups[1].HostIDs) != 2 {
		t.Fatalf("group edit was not atomic: %#v %v", groups, err)
	}
	if err = store.DeleteHost(first.ID); err != nil {
		t.Fatal(err)
	}
	groups, err = store.ListHostGroups()
	if err != nil || len(groups) != 2 || len(groups[0].HostIDs) != 0 || len(groups[1].HostIDs) != 1 || groups[1].HostIDs[0] != second.ID {
		t.Fatalf("stale memberships: %#v %v", groups, err)
	}
	if err = store.DeleteHostGroup(group.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = store.GetHost(second.ID); err != nil {
		t.Fatal(err)
	}
}
