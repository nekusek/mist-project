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
			"choose --default local --timeout 5000 selected || goto local\ngoto ${selected}",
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

func TestUEFILocalSystems(t *testing.T) {
	host := &models.Host{Name: "school", BootMode: "uefi", Arch: "x86_64"}
	ctx := BootContext{Host: host, PXE: models.PXESettings{ShowQuickImage: true}}
	check := func(windows, ubuntu bool, def string) {
		t.Helper()
		s := RenderScript(ctx)
		if strings.Contains(s, "item windows  Boot Windows 11") != windows ||
			strings.Contains(s, "item ubuntu  Boot Ubuntu Desktop") != ubuntu ||
			!strings.Contains(s, "choose --default "+def+" --timeout 5000 selected") {
			t.Fatal(s)
		}
	}
	check(true, true, "windows")
	host.Disks = []models.Disk{{EFI: &models.EFILoaders{Windows: true}}, {EFI: &models.EFILoaders{Shim: true}, Transport: "usb"}}
	check(true, false, "windows")
	host.Disks[1].Transport = "nvme"
	check(true, true, "windows")
	host.LocalBoot = "ubuntu"
	check(true, true, "ubuntu")
	s := RenderScript(ctx)
	for _, fragment := range []string{
		":local\ngoto ubuntu", ":ubuntu\nclear selected",
		`\EFI\ubuntu\shimx64.efi || goto ubuntu_grub`, `\EFI\ubuntu\grubx64.efi || goto boot_failed`,
		"set mist_boot_failed 1", ":retry_local\nchoose --default ubuntu selected",
		"item menu_deploy  Deploy image", "item quickreg  Quick host registration",
	} {
		if !strings.Contains(s, fragment) {
			t.Fatalf("missing %s in %s", fragment, s)
		}
	}
	host.LocalBoot = ""
	host.Disks[0].EFI = nil
	host.Disks[1].EFI = &models.EFILoaders{GRUB: true}
	check(false, true, "ubuntu")
	ctx.PXE.Extended = true
	ctx.PXE.DefaultItem = "quickreg"
	check(false, true, "quickreg")
	ctx.PXE.Extended = false
	ctx.BootMode = "pcbios"
	check(false, false, "local")
	ctx.BootMode = "efi"
	ctx.Arch = "arm64"
	check(false, false, "local")
	ctx.Arch = "x86_64"
	ctx.Task = &models.Task{Type: "capture", Token: "ticket"}
	ctx.Image = &models.Image{Slug: "test"}
	if s := RenderScript(ctx); strings.Contains(s, "sanboot") || !strings.Contains(s, "mist_task_type=capture") {
		t.Fatal(s)
	}
}

func TestRegistrationPolicyAndDualBoot(t *testing.T) {
	ctx := BootContext{Arch: "x86_64", BootMode: "uefi", AgentToken: "ticket", PXE: models.PXESettings{
		RegistrationMode: "known", DualBoot: "ubuntu", Extended: true, DefaultItem: "quickreg", ShowQuickImage: true, DeployPIN: "set",
	}}
	checkBlocked := func(preferred string) {
		t.Helper()
		script := RenderScript(ctx)
		for _, id := range []string{"quickreg", "fullreg", "item inventory", "mist_agent_token="} {
			if strings.Contains(script, id) {
				t.Fatalf("unexpected %q in restricted menu", id)
			}
		}
		if !strings.Contains(script, "choose --default "+preferred+" --timeout") {
			t.Fatalf("missing fallback %s", preferred)
		}
	}
	checkBlocked("windows")
	ctx.Host = &models.Host{Disks: []models.Disk{{EFI: &models.EFILoaders{Windows: true, Shim: true}}}}
	if !strings.Contains(RenderScript(ctx), "mist_agent_token=ticket") {
		t.Fatal("known host cannot refresh inventory")
	}
	ctx.PXE.RegistrationMode = "disabled"
	checkBlocked("ubuntu")
	ctx.Host.LocalBoot = "windows"
	checkBlocked("windows")
	ctx.Host.LocalBoot = ""
	ctx.Host.Disks[0].EFI.Shim = false
	checkBlocked("windows")
}
