package ipxe

import (
	"fmt"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

type BootContext struct {
	ServerURL    string
	AgentToken   string
	MAC          string
	BootIF       string
	Arch         string
	BootMode     string
	Host         *models.Host
	Task         *models.Task
	Image        *models.Image
	Mcast        *models.MulticastSession
	Images       []models.Image
	ActiveMcasts []models.MulticastSession
	PXE          models.PXESettings
}

func RenderScript(ctx BootContext) string {
	var b strings.Builder
	b.WriteString("#!ipxe\n")
	b.WriteString("isset ${netX/mac} && set boot_mac ${netX/mac} || set boot_mac " + ctx.MAC + "\n")

	if ctx.Task != nil && ctx.Image != nil {
		b.WriteString(renderTaskBoot(ctx))
		return b.String()
	}

	b.WriteString(renderMenu(ctx))
	return b.String()
}

func renderTaskBoot(ctx BootContext) string {
	zstdLevel := ctx.Image.ZstdLevel
	if zstdLevel < 1 || zstdLevel > 19 {
		zstdLevel = 3
	}

	args := []string{
		"initrd=initramfs-mist.cpio.zst",
		"BOOTIF=${boot_mac}",
		fmt.Sprintf("mist_server=%s", ctx.ServerURL),
		fmt.Sprintf("mist_task_id=%d", ctx.Task.ID),
		fmt.Sprintf("mist_task_token=%s", ctx.Task.Token),
		fmt.Sprintf("mist_task_type=%s", ctx.Task.Type),
		fmt.Sprintf("mist_image_slug=%s", ctx.Image.Slug),
		fmt.Sprintf("mist_image_id=%d", ctx.Image.ID),
		fmt.Sprintf("mist_resizable=%t", ctx.Image.Resizable),
		fmt.Sprintf("mist_zstd_level=%d", zstdLevel),
		"quiet",
		"ip=none",
	}

	if ctx.Task.Type == "multicast_deploy" && ctx.Mcast != nil {
		args = append(args,
			fmt.Sprintf("mist_mcast_addr=%s", ctx.Mcast.McastAddr),
			fmt.Sprintf("mist_mcast_port=%d", ctx.Mcast.Port),
			fmt.Sprintf("mist_mcast_session=%d", ctx.Mcast.ID),
		)
	}
	if extra := strings.TrimSpace(ctx.PXE.KernelArgs); extra != "" {
		args = append(args, extra)
	}

	var b strings.Builder
	b.WriteString(fmt.Sprintf("echo Mist Project: starting %s task #%d (%s)\n", ctx.Task.Type, ctx.Task.ID, ctx.Image.Name))
	b.WriteString(fmt.Sprintf("kernel %s/boot/vmlinuz-mist %s\n", ctx.ServerURL, strings.Join(args, " ")))
	b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\n", ctx.ServerURL))
	b.WriteString("boot\n")
	return b.String()
}

func renderMenu(ctx BootContext) string {
	pxe := ctx.PXE
	if pxe.MenuTitle == "" {
		pxe.MenuTitle = "Mist Project Boot Console"
	}
	if pxe.TimeoutSec <= 0 {
		pxe.TimeoutSec = 8
	}
	if pxe.DefaultItem == "" {
		pxe.DefaultItem = "local"
	}

	hostLabel := "Unregistered Workstation"
	roomLabel := "Unassigned"
	if ctx.Host != nil {
		hostLabel = ctx.Host.Name
		if ctx.Host.RoomName != "" {
			roomLabel = ctx.Host.RoomName
		}
	}

	var b strings.Builder
	if pxe.UseBackground {
		b.WriteString(fmt.Sprintf("console --x 1024 --y 768 --picture %s/api/v1/ipxe/bg.png ||\n", ctx.ServerURL))
	}
	b.WriteString("colour --rgb 0xffffff 7 ||\n")
	b.WriteString("colour --rgb 0x0f172a 0 ||\n")
	b.WriteString("colour --rgb 0x38bdf8 6 ||\n")
	b.WriteString("colour --rgb 0x6366f1 4 ||\n")
	b.WriteString("cpair --foreground 7 --background 0 0 ||\n")
	b.WriteString("cpair --foreground 7 --background 4 1 ||\n")
	b.WriteString("cpair --foreground 6 --background 0 2 ||\n")
	b.WriteString("cpair --foreground 7 --background 0 3 ||\n")

	b.WriteString("\n:menu\n")
	b.WriteString(fmt.Sprintf("menu %s\n", pxe.MenuTitle))
	b.WriteString(fmt.Sprintf("item --gap -- Host: %s | Lab: %s | MAC: ${boot_mac} | IP: ${netX/ip}\n", hostLabel, roomLabel))
	b.WriteString("item --gap -- --------------------------------------------------------------------------\n")
	b.WriteString("item local                Boot from Local Hard Drive\n")
	b.WriteString("item quickreg             Quick Host Registration (Auto)\n")
	b.WriteString("item fullreg              Full Host Registration & Lab Assignment\n")

	if pxe.ShowQuickImage && len(ctx.Images) > 0 {
		b.WriteString("item menu_deploy          Quick Image Deploy (Unicast) -->\n")
	}
	if pxe.ShowCapture && len(ctx.Images) > 0 {
		b.WriteString("item menu_capture         Capture Disk to Image -->\n")
	}
	if pxe.ShowMulticast && len(ctx.ActiveMcasts) > 0 {
		b.WriteString(fmt.Sprintf("item menu_multicast       Join Active Multicast Session (%d live) -->\n", len(ctx.ActiveMcasts)))
	}

	b.WriteString("item --gap -- --------------------------------------------------------------------------\n")
	if pxe.ShowDiag {
		b.WriteString("item diag                 Hardware & Dual-NIC Diagnostics (Live Linux)\n")
	}
	b.WriteString("item netinfo              Show iPXE Network & PCI Info\n")
	b.WriteString("item shell                iPXE Command Shell\n")
	b.WriteString("item reboot               Reboot Workstation\n")
	b.WriteString("item poweroff             Power Off Workstation\n")
	b.WriteString(fmt.Sprintf("choose --default %s --timeout %d selected || goto %s\n", pxe.DefaultItem, pxe.TimeoutSec*1000, pxe.DefaultItem))
	b.WriteString("goto ${selected}\n\n")

	b.WriteString(":local\n")
	b.WriteString("echo Booting from local storage...\n")
	b.WriteString("iseq ${platform} efi && exit 1 || sanboot --no-describe --drive 0x80 || exit 1\n\n")

	b.WriteString(":quickreg\n")
	b.WriteString(fmt.Sprintf(
		"kernel %s/boot/vmlinuz-mist initrd=initramfs-mist.cpio.zst BOOTIF=${boot_mac} mist_server=%s mist_agent_token=%s mist_task_type=register quiet ip=none\n",
		ctx.ServerURL, ctx.ServerURL, ctx.AgentToken,
	))
	b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\nboot\n\n", ctx.ServerURL))

	b.WriteString(":fullreg\n")
	b.WriteString(fmt.Sprintf(
		"kernel %s/boot/vmlinuz-mist initrd=initramfs-mist.cpio.zst BOOTIF=${boot_mac} mist_server=%s mist_agent_token=%s mist_task_type=interactive_register quiet ip=none\n",
		ctx.ServerURL, ctx.ServerURL, ctx.AgentToken,
	))
	b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\nboot\n\n", ctx.ServerURL))

	if pxe.ShowQuickImage && len(ctx.Images) > 0 {
		b.WriteString(":menu_deploy\n")
		if pxe.DeployPIN != "" {
			b.WriteString("echo -n Enter Mist Deploy PIN: \n")
			b.WriteString("read pin\n")
			b.WriteString(fmt.Sprintf("iseq ${pin} %s || goto pin_denied\n", pxe.DeployPIN))
		}
		b.WriteString("menu Quick Image Deploy (Unicast)\n")
		for _, img := range ctx.Images {
			if !img.IsEnabled {
				continue
			}
			b.WriteString(fmt.Sprintf("item deploy_%d            %s [%s / %s]\n", img.ID, img.Name, img.OSType, strings.ToUpper(img.DiskLayout)))
		}
		b.WriteString("item menu                 <-- Back to Main Menu\n")
		b.WriteString("choose target || goto menu\n")
		b.WriteString("goto ${target}\n\n")

		for _, img := range ctx.Images {
			if !img.IsEnabled {
				continue
			}
			b.WriteString(fmt.Sprintf(":deploy_%d\n", img.ID))
			b.WriteString(fmt.Sprintf("chain %s/api/v1/ipxe/quick-deploy?mac=${boot_mac}&image_id=%d&token=%s\n\n", ctx.ServerURL, img.ID, ctx.AgentToken))
		}
	}

	if pxe.ShowCapture && len(ctx.Images) > 0 {
		b.WriteString(":menu_capture\n")
		if pxe.DeployPIN != "" {
			b.WriteString("echo -n Enter Mist Capture PIN: \n")
			b.WriteString("read pin\n")
			b.WriteString(fmt.Sprintf("iseq ${pin} %s || goto pin_denied\n", pxe.DeployPIN))
		}
		b.WriteString("menu Capture Workstation Disk to Image\n")
		for _, img := range ctx.Images {
			if img.IsProtected {
				continue
			}
			b.WriteString(fmt.Sprintf("item capture_%d           Overwrite/Capture -> %s\n", img.ID, img.Name))
		}
		b.WriteString("item menu                 <-- Back to Main Menu\n")
		b.WriteString("choose cap_target || goto menu\n")
		b.WriteString("goto ${cap_target}\n\n")

		for _, img := range ctx.Images {
			if img.IsProtected {
				continue
			}
			b.WriteString(fmt.Sprintf(":capture_%d\n", img.ID))
			b.WriteString(fmt.Sprintf("chain %s/api/v1/ipxe/quick-capture?mac=${boot_mac}&image_id=%d&token=%s\n\n", ctx.ServerURL, img.ID, ctx.AgentToken))
		}
	}

	if pxe.ShowMulticast && len(ctx.ActiveMcasts) > 0 {
		b.WriteString(":menu_multicast\n")
		b.WriteString("menu Active Multicast Sessions\n")
		for _, mc := range ctx.ActiveMcasts {
			b.WriteString(fmt.Sprintf("item mcast_%d             Session #%d: %s (%s:%d)\n", mc.ID, mc.ID, mc.ImageName, mc.McastAddr, mc.Port))
		}
		b.WriteString("item menu                 <-- Back to Main Menu\n")
		b.WriteString("choose mc_target || goto menu\n")
		b.WriteString("goto ${mc_target}\n\n")

		for _, mc := range ctx.ActiveMcasts {
			b.WriteString(fmt.Sprintf(":mcast_%d\n", mc.ID))
			b.WriteString(fmt.Sprintf("chain %s/api/v1/ipxe/join-multicast?mac=${boot_mac}&session_id=%d&token=%s\n\n", ctx.ServerURL, mc.ID, ctx.AgentToken))
		}
	}

	if pxe.ShowDiag {
		b.WriteString(":diag\n")
		b.WriteString(fmt.Sprintf(
			"kernel %s/boot/vmlinuz-mist initrd=initramfs-mist.cpio.zst BOOTIF=${boot_mac} mist_server=%s mist_agent_token=%s mist_task_type=diag quiet ip=none\n",
			ctx.ServerURL, ctx.ServerURL, ctx.AgentToken,
		))
		b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\nboot\n\n", ctx.ServerURL))
	}

	b.WriteString(":pin_denied\n")
	b.WriteString("echo Invalid PIN!\nsleep 2\ngoto menu\n\n")

	b.WriteString(":netinfo\n")
	b.WriteString("ifstat\nroute\necho Platform: ${platform} | Arch: ${buildarch} | BOOTIF: ${boot_mac}\nprompt Press any key to return to menu...\ngoto menu\n\n")

	b.WriteString(":shell\nshell\ngoto menu\n\n")
	b.WriteString(":reboot\nreboot\n\n")
	b.WriteString(":poweroff\npoweroff\n")
	return b.String()
}
