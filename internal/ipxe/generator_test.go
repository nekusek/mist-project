package ipxe

import (
	"strings"
	"testing"

	"github.com/mist-project/mist/internal/models"
)

func TestRenderTaskBootMulticast(t *testing.T) {
	script := RenderScript(BootContext{
		ServerURL: "http://10.0.0.10:8080",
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
		"vmlinuz-mist",
		"initramfs-mist.cpio.zst",
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("expected script to contain %q\n%s", want, script)
		}
	}
}

func TestRenderMenuFallback(t *testing.T) {
	script := RenderScript(BootContext{
		ServerURL:  "http://10.0.0.10:8080",
		AgentToken: "agent-secret",
		MAC:        "11:22:33:44:55:66",
		Images: []models.Image{
			{ID: 1, Name: "Ubuntu Lab", OSType: "linux"},
		},
	})
	if !strings.Contains(script, "item register") || !strings.Contains(script, "item deploy_1") {
		t.Fatalf("unexpected menu script:\n%s", script)
	}
}
