package ipxe

import (
	"strings"
	"testing"
	"time"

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
		Host:       &models.Host{Name: "PC", Enabled: true},
		Images: []models.Image{
			{ID: 1, Name: "Ubuntu Lab", OSType: "linux", DiskLayout: "gpt", IsEnabled: true, CapturedAt: new(time.Time)},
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
		"item --secret mist_password", "param password ${mist_password}",
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("expected menu to contain %q\n%s", want, script)
		}
	}
}

func TestDeployEntry(t *testing.T) {
	ctx := BootContext{PXE: models.PXESettings{ShowQuickImage: true}}
	check := func(want string) {
		t.Helper()
		s := RenderScript(ctx)
		if !strings.Contains(s, "item menu_deploy  Deploy image") || !strings.Contains(s, want) || strings.Contains(s, "quick-deploy?") || strings.Contains(s, "private-name") {
			t.Fatal(s)
		}
	}
	check("set a PXE password")
	ctx.Host = &models.Host{Enabled: true, Name: "test"}
	ctx.Images = []models.Image{{ID: 1, Name: "private-name", IsEnabled: true, CapturedAt: new(time.Time)}, {ID: 2, Name: "not-ready", IsEnabled: true}}
	ctx.PXE.DeployPIN = "secret123"
	check("/unlock?")
	s := RenderOperatorMenu(ctx, "deploy", "onetime")
	if !strings.Contains(s, "item pick_1") || strings.Contains(s, "item pick_2") || !strings.Contains(s, "item cancel  Cancel") || !strings.Contains(s, "/quick-deploy?") || strings.Contains(s, "secret123") || !strings.Contains(s, "param ticket onetime") {
		t.Fatal(s)
	}
	ctx.PXE.ShowQuickImage = false
	if strings.Contains(RenderScript(ctx), "menu_deploy") {
		t.Fatal("disabled deployment still visible")
	}
}
