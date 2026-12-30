package db

import (
	"path/filepath"
	"testing"

	"github.com/mist-project/mist/internal/models"
)

func TestImagingDiskSelections(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "mist.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	h, err := s.CreateHost(&models.Host{Enabled: true, Name: "dual", PrimaryMAC: "52:54:00:11:44:60"})
	if err != nil {
		t.Fatal(err)
	}
	img, err := s.CreateImage(&models.Image{IsEnabled: true, Name: "Windows"})
	if err != nil {
		t.Fatal(err)
	}
	inventory := []models.Disk{{Name: "sda", Model: "HDD", Serial: "storage", Size: 1000204886016}, {Name: "nvme0n1", Model: "QEMU NVMe Ctrl   ", Serial: "MISTTEST    ", Size: 536870912}}
	refresh := func() {
		if err = s.UpdateHostInventory(h.ID, "", "", "", "", "", "", "", 0, "", 0, nil, "", inventory); err != nil {
			t.Fatal(err)
		}
		h, err = s.GetHost(h.ID)
		if err != nil {
			t.Fatal(err)
		}
	}
	refresh()
	source, target := h.Disks[1].ID, h.Disks[0].ID
	if source != "5d5820a6f9db8a44272690c6c13f90e553aac604589887a687c0b908d5d7d399" || target == "" || source == target {
		t.Fatal("unexpected identities")
	}
	h.CaptureDiskID = "forged"
	h.Disks[0].ID = "forged"
	if _, err = s.UpdateHost(h.ID, h); err == nil {
		t.Fatal("accepted forged disk")
	}
	h.CaptureDiskID, h.DeployDiskID = source, target
	if _, err = s.UpdateHost(h.ID, h); err != nil {
		t.Fatal(err)
	}
	inventory[0].Name = "sdb"
	inventory[1].Name = "nvme2n1"
	refresh()
	if h.CaptureDiskID != h.Disks[1].ID || h.DeployDiskID != h.Disks[0].ID {
		t.Fatal("disk selection changed after reenumeration")
	}
	for kind, want := range map[string]string{"capture": source, "deploy": target, "multicast_deploy": target} {
		if kind == "multicast_deploy" {
			_, err = s.CreateMulticastSession(&models.MulticastSession{ImageID: img.ID}, []int64{h.ID})
		} else {
			_, err = s.CreateTask(kind, h.ID, nil, img.ID, nil)
		}
		if err != nil {
			t.Fatal(err)
		}
		task, err := s.GetPendingTaskForHost(h.ID)
		if err != nil || task.DiskID != want {
			t.Fatalf("%s task %v %v", kind, task, err)
		}
		h.DeployDiskID = ""
		if _, err = s.UpdateHost(h.ID, h); err == nil {
			t.Fatal("changed queued destination")
		}
		h.DeployDiskID = target
		if err = s.CancelTask(task.ID); err != nil {
			t.Fatal(err)
		}
	}
	inventory = inventory[1:]
	refresh()
	if h.DeployDiskID != target {
		t.Fatal("missing destination silently changed to automatic")
	}
	h.CaptureDiskID, h.DeployDiskID = "", ""
	if _, err = s.UpdateHost(h.ID, h); err != nil {
		t.Fatal(err)
	}
}
func TestUnavailableDiskIdentities(t *testing.T) {
	disks := []models.Disk{
		{Name: "sda", Serial: "a", Size: 8}, {Name: "sdb", Serial: "a ", Size: 8},
		{Name: "sdc", Serial: "usb", Transport: "usb", Size: 8}, {Name: "sdd", Size: 8},
		{Name: "sde", Serial: "e", Size: 8, ReadOnly: true}, {Name: "sdf", Serial: "f", Size: 8, Removable: true},
		{Name: "sda1", Serial: "g", Size: 8, ID: "forged"},
	}
	identifyDisks(disks)
	for _, d := range disks {
		if d.ID != "" {
			t.Fatalf("unsafe disk %s", d.Name)
		}
	}
}

func TestLocalBootSurvivesInventory(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "mist.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	h, err := store.CreateHost(&models.Host{Enabled: true, Name: "uefi", PrimaryMAC: "52:54:00:11:44:61"})
	if err != nil {
		t.Fatal(err)
	}
	if h.LocalBoot != "" || store.GetPXESettings().TimeoutSec != 5 {
		t.Fatal("unexpected defaults")
	}
	h.LocalBoot = "ubuntu"
	if _, err = store.UpdateHost(h.ID, h); err != nil {
		t.Fatal(err)
	}
	inv := []models.Disk{{Name: "nvme0n1", Serial: "one", Size: 512, EFI: &models.EFILoaders{Windows: true, Shim: true}}}
	if err = store.UpdateHostInventory(h.ID, "", "x86_64", "uefi", "", "", "", "", 0, "", 0, nil, "", inv); err != nil {
		t.Fatal(err)
	}
	h, err = store.FindHostByMAC(h.PrimaryMAC)
	if err != nil || h.LocalBoot != "ubuntu" || len(h.Disks) != 1 || h.Disks[0].EFI == nil || !h.Disks[0].EFI.Shim || !h.Disks[0].EFI.Windows {
		t.Fatal(h, err)
	}
	h.LocalBoot = "menu_deploy"
	if _, err = store.UpdateHost(h.ID, h); err == nil {
		t.Fatal("non-OS default accepted")
	}
}
