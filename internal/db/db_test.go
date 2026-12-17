package db

import (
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
