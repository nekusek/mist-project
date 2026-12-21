package ipxe

import (
	"bytes"
	"os"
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
			Extended: true, MenuTitle: "School PXE",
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

func TestCompactMenu(t *testing.T) {
	ctx := BootContext{Host: &models.Host{Name: "PC", Enabled: true}, PXE: models.PXESettings{
		Order: strings.Join(items, ","), DefaultItem: "fullreg", ShowQuickImage: true, ShowCapture: true, ShowDiag: true, ShowMulticast: true, DeployPIN: "sample-hash"}}
	for _, extended := range []bool{false, true} {
		ctx.PXE.Extended = extended
		script := RenderScript(ctx)
		main, _, _ := strings.Cut(script, "choose --default")
		if strings.Contains(script, "[Password]") || !strings.Contains(script, "item --secret mist_password") || !strings.Contains(main, "item menu_capture  Capture image") {
			t.Fatal(script)
		}
		if extended {
			if !strings.Contains(main, "item fullreg") || !strings.Contains(main, "item menu_multicast") {
				t.Fatal(main)
			}
		} else if strings.Count(main, "\nitem ") != 5 || !strings.Contains(script, "choose --default local") || strings.Contains(script, "item shell") || strings.Contains(script, "item quickreg") {
			t.Fatal(script)
		}
	}
	ctx.PXE.Extended = false
	ctx.Host = nil
	if !strings.Contains(RenderScript(ctx), "item quickreg") {
		t.Fatal("no way to register")
	}
}

func TestLocalBoot(t *testing.T) {
	for _, extended := range []bool{false, true} {
		s := RenderScript(BootContext{PXE: models.PXESettings{Extended: extended}})
		for _, want := range []string{
			"choose --default local --timeout 8000 selected || goto local\ngoto ${selected}",
			":local\niseq ${platform} efi && goto local_efi ||\nsanboot --no-describe --drive 0x80 || exit 0\nexit 0",
			":local_efi\nclear selected ||\niseq ${buildarch} x86_64 || exit 0",
			`sanboot --no-describe --drive 0 --filename \EFI\Microsoft\Boot\bootmgfw.efi || exit 0` + "\nexit 0",
		} {
			if !strings.Contains(s, want) {
				t.Fatalf("extended=%v: missing %q in %s", extended, want, s)
			}
		}
	}
}

func TestUSBBootloaderMatchesLegacyMenu(t *testing.T) {
	chain, err := os.ReadFile("../../client/ipxe/chain.ipxe")
	if err != nil {
		t.Fatal(err)
	}
	loader, err := os.ReadFile("../../client/ipxe/prebuilt/snponly-usb.efi")
	if err != nil {
		t.Fatal(err)
	}
	if len(chain) == 0 || !bytes.Contains(loader, chain) {
		t.Fatal("rebuild snponly-usb.efi after updating the embedded script")
	}
	if !bytes.Contains(chain, []byte(`iseq ${platform}/${buildarch}/${selected} efi/x86_64/local || exit 0`)) {
		t.Fatal("only local selections on x64 UEFI should trigger the compatibility path")
	}
}
