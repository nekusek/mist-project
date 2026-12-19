package ipxe

import (
	"strings"
	"testing"

	"github.com/mist-project/mist/internal/models"
)

func TestRenderTaskBootMulticast(t *testing.T) {
	script := RenderScript(BootContext{
		ServerURL: "http://10.0.0.10",
		MAC:       "aa:bb:cc:dd:ee:ff",
		Task: &models.Task{
			ID:    42,
			Type:  "multicast_deploy",
			Token: "tok123",
		},
		Image: &models.Image{
			ID:        3,
			Name:      "Win11 Lab",
			Slug:      "win11-lab",
			Resizable: true,
			ZstdLevel: 5,
		},
		Mcast: &models.MulticastSession{
			ID:        7,
			McastAddr: "239.10.10.10",
			Port:      9000,
		},
	})

	for _, want := range []string{
		"#!ipxe",
		"BOOTIF=${boot_mac}",
		"mist_task_type=multicast_deploy",
		"mist_mcast_addr=239.10.10.10",
		"mist_mcast_port=9000",
		"mist_image_slug=win11-lab",
		"mist_zstd_level=5",
		"vmlinuz-mist",
		"initramfs-mist.cpio.zst",
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("expected script to contain %q\n%s", want, script)
		}
	}
}

func TestRenderMenuRichFOG(t *testing.T) {
	script := RenderScript(BootContext{
		ServerURL:  "http://10.0.0.10",
		AgentToken: "agent-secret",
		MAC:        "11:22:33:44:55:66",
		Images: []models.Image{
			{ID: 1, Name: "Ubuntu Lab", OSType: "linux", DiskLayout: "gpt", IsEnabled: true},
		},
		PXE: models.PXESettings{
			MenuTitle:      "School PXE",
			TimeoutSec:     10,
			DefaultItem:    "local",
			ShowQuickImage: true,
			ShowDiag:       true,
			DeployPIN:      "4321",
			UseBackground:  true,
		},
	})

	if strings.Contains(script, "4321") || strings.Contains(script, "&token=") {
		t.Fatal("secret in menu")
	}
	for _, want := range []string{
		"console --x 1024 --y 768 --picture",
		"item quickreg",
		"item fullreg",
		"item menu_deploy",
		"item diag",
		"item deploy_1",
		"param pin ${pin}",
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("expected menu to contain %q\n%s", want, script)
		}
	}
}
