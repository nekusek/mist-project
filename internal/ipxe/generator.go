package ipxe

import (
	"fmt"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

type BootContext struct {
	ServerURL  string
	AgentToken string
	MAC        string
	BootIF     string
	Arch       string
	BootMode   string
	Host       *models.Host
	Task       *models.Task
	Image      *models.Image
	Mcast      *models.MulticastSession
	Images     []models.Image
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
	var args []string
	args = append(args,
		"initrd=initramfs-mist.cpio.zst",
		"BOOTIF=${boot_mac}",
		fmt.Sprintf("mist_server=%s", ctx.ServerURL),
		fmt.Sprintf("mist_task_id=%d", ctx.Task.ID),
		fmt.Sprintf("mist_task_token=%s", ctx.Task.Token),
		fmt.Sprintf("mist_task_type=%s", ctx.Task.Type),
		fmt.Sprintf("mist_image_slug=%s", ctx.Image.Slug),
		fmt.Sprintf("mist_image_id=%d", ctx.Image.ID),
		fmt.Sprintf("mist_resizable=%t", ctx.Image.Resizable),
		"quiet",
		"ip=none",
	)

	if ctx.Task.Type == "multicast_deploy" && ctx.Mcast != nil {
		args = append(args,
			fmt.Sprintf("mist_mcast_addr=%s", ctx.Mcast.McastAddr),
			fmt.Sprintf("mist_mcast_port=%d", ctx.Mcast.Port),
			fmt.Sprintf("mist_mcast_session=%d", ctx.Mcast.ID),
		)
	}

	var b strings.Builder
	b.WriteString(fmt.Sprintf("echo Mist Project: starting %s task #%d (%s)\n", ctx.Task.Type, ctx.Task.ID, ctx.Image.Name))
	b.WriteString(fmt.Sprintf("kernel %s/boot/vmlinuz-mist %s\n", ctx.ServerURL, strings.Join(args, " ")))
	b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\n", ctx.ServerURL))
	b.WriteString("boot\n")
	return b.String()
}

func renderMenu(ctx BootContext) string {
	hostLabel := "Unregistered Host (" + ctx.MAC + ")"
	if ctx.Host != nil {
		hostLabel = fmt.Sprintf("%s (%s)", ctx.Host.Name, ctx.Host.PrimaryMAC)
	}

	var b strings.Builder
	b.WriteString(":menu\n")
	b.WriteString(fmt.Sprintf("menu Mist Project - %s\n", hostLabel))
	b.WriteString("item --gap --             ------------------------- Actions -------------------------\n")
	b.WriteString("item local                Boot from local drive\n")
	b.WriteString("item register             Register / Update Host Hardware Inventory\n")

	if len(ctx.Images) > 0 {
		b.WriteString("item --gap --             ---------------------- Quick Deploy -----------------------\n")
		for _, img := range ctx.Images {
			b.WriteString(fmt.Sprintf("item deploy_%d            Deploy: %s (%s)\n", img.ID, img.Name, img.OSType))
		}
	}

	b.WriteString("item --gap --             ------------------------- System --------------------------\n")
	b.WriteString("item reboot               Reboot\n")
	b.WriteString("item shell                iPXE Shell\n")
	b.WriteString("choose --default local --timeout 8000 selected || goto local\n")
	b.WriteString("goto ${selected}\n\n")

	b.WriteString(":local\n")
	b.WriteString("echo Booting from local disk...\n")
	b.WriteString("exit 1\n\n")

	b.WriteString(":register\n")
	b.WriteString(fmt.Sprintf(
		"kernel %s/boot/vmlinuz-mist initrd=initramfs-mist.cpio.zst BOOTIF=${boot_mac} mist_server=%s mist_agent_token=%s mist_task_type=register quiet ip=none\n",
		ctx.ServerURL, ctx.ServerURL, ctx.AgentToken,
	))
	b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\n", ctx.ServerURL))
	b.WriteString("boot\n\n")

	for _, img := range ctx.Images {
		b.WriteString(fmt.Sprintf(":deploy_%d\n", img.ID))
		b.WriteString(fmt.Sprintf(
			"chain %s/api/v1/ipxe/quick-deploy?mac=${boot_mac}&image_id=%d&token=%s\n\n",
			ctx.ServerURL, img.ID, ctx.AgentToken,
		))
	}

	b.WriteString(":reboot\nreboot\n\n")
	b.WriteString(":shell\nshell\n")
	return b.String()
}
