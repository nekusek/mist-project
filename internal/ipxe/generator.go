package ipxe

import (
	"fmt"
	"regexp"
	"slices"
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

	if !ValidSettings(ctx.PXE) {
		ctx.PXE.KernelArgs = ""
		ctx.PXE.DefaultItem = "local"
		ctx.PXE.Order = ""
	}
	if ctx.Task != nil && ctx.Image != nil {
		if !slug.MatchString(ctx.Image.Slug) {
			return "#!ipxe\necho Invalid image identifier\nexit 1\n"
		}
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
		fmt.Sprintf("mist_partition=%d", ctx.Image.PartitionNumber),
		fmt.Sprintf("mist_image_id=%d", ctx.Image.ID),
		fmt.Sprintf("mist_resizable=%t", ctx.Image.Resizable && ctx.Image.ImageType != "single_disk_non_resizable"),
		fmt.Sprintf("mist_zstd_level=%d", zstdLevel),
		"quiet",
		"ip=none",
	}

	if ctx.Task.Type == "multicast_deploy" && ctx.Mcast != nil {
		args = append(args,
			fmt.Sprintf("mist_mcast_addr=%s", ctx.Mcast.McastAddr),
			fmt.Sprintf("mist_mcast_port=%d", ctx.Mcast.Port),
			fmt.Sprintf("mist_mcast_session=%d", ctx.Mcast.ID), fmt.Sprintf("mist_mcast_wait=%d", ctx.Mcast.MaxWaitSec), fmt.Sprintf("mist_mcast_ttl=%d", ctx.Mcast.TTL),
		)
	}
	if extra := strings.TrimSpace(ctx.PXE.KernelArgs); extra != "" {
		args = append(args, extra)
	}

	var b strings.Builder
	b.WriteString(fmt.Sprintf("echo Mist Project: starting %s task #%d (%s)\n", ctx.Task.Type, ctx.Task.ID, label(ctx.Image.Name)))
	b.WriteString(fmt.Sprintf("kernel %s/boot/vmlinuz-mist %s\n", ctx.ServerURL, strings.Join(args, " ")))
	b.WriteString(fmt.Sprintf("initrd %s/boot/initramfs-mist.cpio.zst\n", ctx.ServerURL))
	b.WriteString("boot\n")
	return b.String()
}

var (
	unsafeLabel = regexp.MustCompile(`[^[:alnum:] ._:/()+-]`)
	slug        = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$`)
	arg         = regexp.MustCompile(`^[a-zA-Z0-9._-]+(=[a-zA-Z0-9,/.:_+-]+)?$`)
	items       = []string{"local", "menu_deploy", "quickreg", "fullreg", "inventory", "menu_capture", "menu_multicast", "diag", "netinfo", "disk", "shell", "reboot", "poweroff"}
)

func label(s string) string { return unsafeLabel.ReplaceAllString(s, " ") }
func ValidSettings(p models.PXESettings) bool {
	if p.TimeoutSec < 0 || p.TimeoutSec > 600 || !slices.Contains([]string{"", "local", "quickreg", "fullreg"}, p.DefaultItem) || len(p.MenuTitle) > 80 || len(p.KernelArgs) > 512 {
		return false
	}
	for _, a := range strings.Fields(p.KernelArgs) {
		k, _, _ := strings.Cut(a, "=")
		if !arg.MatchString(a) || strings.HasPrefix(k, "mist_") || slices.Contains([]string{"init", "initrd", "rdinit", "BOOTIF", "--"}, k) {
			return false
		}
	}
	if p.Order != "" {
		order := strings.Split(p.Order, ",")
		if len(order) != len(items) {
			return false
		}
		for _, id := range items {
			if !slices.Contains(order, id) {
				return false
			}
		}
	}
	return true
}

// Keep the two OS entries together in the existing "local" order slot.
// Older clients have no EFI inventory. Offer both paths until registration
// records which loaders exist. The running firmware takes precedence.
func localSystems(ctx BootContext) (windows, ubuntu bool, preferred string) {
	mode, arch := ctx.BootMode, ctx.Arch
	if ctx.Host != nil {
		if mode == "" {
			mode = ctx.Host.BootMode
		}
		if arch == "" {
			arch = ctx.Host.Arch
		}
	}
	if (mode != "efi" && mode != "uefi") || (arch != "x86_64" && arch != "amd64") {
		return false, false, "local"
	}
	preferred = "windows"
	if ctx.Host != nil {
		for _, disk := range ctx.Host.Disks {
			if disk.Removable || disk.Transport == "usb" || disk.EFI == nil {
				continue
			}
			windows = windows || disk.EFI.Windows
			ubuntu = ubuntu || disk.EFI.Shim || disk.EFI.GRUB
		}
		if ctx.Host.LocalBoot == "ubuntu" || (ctx.Host.LocalBoot == "" && ubuntu && (!windows || ctx.PXE.DualBoot == "ubuntu")) {
			preferred = "ubuntu"
		}
	}
	if !windows && !ubuntu {
		return true, true, preferred
	}
	// An explicit choice remains accessible after a disk change. Failure
	// returns to the menu instead of silently switching operating systems.
	return windows || preferred == "windows", ubuntu || preferred == "ubuntu", preferred
}

func renderMenu(ctx BootContext) string {
	p := ctx.PXE
	if p.MenuTitle == "" {
		p.MenuTitle = "Mist Project Boot Console"
	}
	if p.TimeoutSec == 0 {
		p.TimeoutSec = 5
	}
	canRegister := p.RegistrationMode != "disabled" && (p.RegistrationMode != "known" || ctx.Host != nil)
	if p.DefaultItem == "" || !p.Extended || !canRegister {
		p.DefaultItem = "local"
	}
	host := "Unregistered workstation"
	if ctx.Host != nil {
		host = label(ctx.Host.Name)
	}
	var b strings.Builder
	line := func(format string, args ...any) { fmt.Fprintf(&b, format+"\n", args...) }
	if p.UseBackground {
		line("console --x 1024 --y 768 --picture %s/api/v1/ipxe/bg.png --left 92 --right 92 --top 110 --bottom 90 || console ||", ctx.ServerURL)
	}
	accent := map[string]string{"ocean": "06b6d4", "emerald": "10b981"}[p.Theme]
	if accent == "" {
		accent = "6366f1"
	}
	line("colour --rgb 0xffffff 7 ||\ncolour --rgb 0x0f172a 0 ||\ncolour --rgb 0x%s 4 ||", accent)
	line("cpair --foreground 7 --background 0 0 ||\ncpair --foreground 7 --background 0 1 ||\ncpair --foreground 7 --background 4 2 ||\ncolour --rgb 0x7dd3fc 6 ||\ncpair --foreground 6 --background 0 3 ||")
	line(":menu\nmenu %s", label(p.MenuTitle))
	line("item --gap -- %s", host)
	line("item --gap -- ${boot_mac}    ${netX/ip}    ${platform}")
	windows, ubuntu, preferred := localSystems(ctx)
	titles := map[string]string{"local": "Boot from local disk"}
	if preferred != "local" {
		delete(titles, "local")
		if p.DefaultItem == "local" {
			p.DefaultItem = preferred
		}
	}
	if canRegister && (ctx.Host == nil || p.Extended || preferred != "local") {
		titles["quickreg"] = "Quick host registration"
	}
	if p.Extended {
		if canRegister {
			titles["fullreg"] = "Full host registration"
			titles["inventory"] = "Update hardware inventory"
		}
		titles["netinfo"] = "Network diagnostics"
		titles["disk"] = "Disk information"
		titles["shell"] = "Troubleshooting shell"
		titles["reboot"] = "Reboot"
		titles["poweroff"] = "Power off"
		if p.ShowDiag {
			titles["diag"] = "Hardware diagnostics"
		}
	}
	if p.ShowQuickImage {
		titles["menu_deploy"] = operatorActions["deploy"]
	}
	if p.ShowCapture {
		titles["menu_capture"] = operatorActions["capture"]
	}
	if OperatorEnabled(p, "multicast") {
		titles["menu_multicast"] = operatorActions["multicast"]
	}
	order := items
	if p.Order != "" {
		order = strings.Split(p.Order, ",")
	}
	for _, id := range order {
		if id == "local" {
			if windows {
				line("item windows  Boot Windows 11")
			}
			if ubuntu {
				line("item ubuntu  Boot Ubuntu Desktop")
			}
		}
		if title := titles[id]; title != "" {
			line("item %s  %s", id, title)
		}
	}
	if preferred == "local" {
		line("choose --default %s --timeout %d selected || goto local\ngoto ${selected}", p.DefaultItem, p.TimeoutSec*1000)
		// Exiting iPXE may return to the firmware picker, especially after a
		// one-time network boot. Drive 0 searches all UEFI disks, including NVMe.
		line(":local")
		line("iseq ${platform} efi && goto local_efi ||")
		line("sanboot --no-describe --drive 0x80 || exit 0")
		line("exit 0")
		line(":local_efi")
		// Tell the compatibility loader that this menu already handled local boot.
		line("clear selected ||")
		line("iseq ${buildarch} x86_64 || exit 0")
		line("echo Starting Windows Boot Manager...")
		line(`sanboot --no-describe --drive 0 --filename \EFI\Microsoft\Boot\bootmgfw.efi || exit 0`)
		line("exit 0")
	} else {
		line("isset ${mist_boot_failed} && goto retry_local ||")
		line("choose --default %s --timeout %d selected || goto local\ngoto ${selected}", p.DefaultItem, p.TimeoutSec*1000)
		line(":retry_local\nchoose --default %s selected || exit 0\ngoto ${selected}", preferred)
		line(":local\ngoto %s", preferred)
		if windows {
			line(":windows\nclear selected ||")
			line("echo Starting Windows Boot Manager...")
			line(`sanboot --no-describe --drive 0 --filename \EFI\Microsoft\Boot\bootmgfw.efi || goto boot_failed`)
			line("exit 0")
		}
		if ubuntu {
			line(":ubuntu\nclear selected ||")
			line("echo Starting Ubuntu...")
			line(`sanboot --no-describe --drive 0 --filename \EFI\ubuntu\shimx64.efi || goto ubuntu_grub`)
			line("exit 0\n:ubuntu_grub")
			line(`sanboot --no-describe --drive 0 --filename \EFI\ubuntu\grubx64.efi || goto boot_failed`)
			line("exit 0")
		}
		line(":boot_failed\necho Could not start the selected EFI loader. Choose another option.\nset mist_boot_failed 1\nsleep 3\ngoto menu")
	}
	for _, action := range []struct{ id, kind string }{{"quickreg", "register"}, {"fullreg", "interactive_register"}, {"inventory", "register"}, {"disk", "disk"}, {"diag", "diag"}} {
		if titles[action.id] == "" {
			continue
		}
		ticket := ""
		if strings.Contains(action.kind, "register") && ctx.AgentToken != "" {
			ticket = " mist_agent_token=" + ctx.AgentToken
		}
		line(":%s\nkernel %s/boot/vmlinuz-mist initrd=initramfs-mist.cpio.zst BOOTIF=${boot_mac} mist_server=%s mist_task_type=%s%s quiet ip=none %s", action.id, ctx.ServerURL, ctx.ServerURL, action.kind, ticket, p.KernelArgs)
		line("initrd %s/boot/initramfs-mist.cpio.zst\nboot", ctx.ServerURL)
	}
	for _, id := range order {
		action, ok := strings.CutPrefix(id, "menu_")
		if !ok || titles[id] == "" {
			continue
		}
		line(":%s", id)
		if ctx.Host == nil && p.DeployPIN != "" {
			line("menu %s", operatorActions[action])
			line("item --gap -- Register this computer in Mist first.")
			line("item menu  Back")
			if canRegister {
				line("item quickreg  Quick host registration")
			}
			line("choose target || goto menu\ngoto ${target}")
			continue
		}
		if p.DeployPIN == "" {
			line("menu %s", operatorActions[action])
			line("item --gap -- Ask an administrator to set a PXE password in Mist.")
			line("item menu  Back")
			line("choose target || goto menu\ngoto menu")
			continue
		}
		line("form %s - Staff only", operatorActions[action])
		line("item --secret mist_password PXE password")
		line("present || goto cancel_password")
		line("params\nparam password ${mist_password}\nclear mist_password")
		line("chain --autofree %s/api/v1/ipxe/unlock?mac=${boot_mac}&action=%s##params || goto denied", ctx.ServerURL, action)
		line("goto menu")
	}
	line(":cancel_password\nclear mist_password ||\ngoto menu")
	line(":denied\necho Access denied or session expired. Check the password and host registration.\nsleep 3\ngoto menu")
	if p.Extended {
		line(":netinfo\nifstat\nroute\nprompt Press any key to return...\ngoto menu")
		line(":shell\nshell\ngoto menu\n:reboot\nreboot\n:poweroff\npoweroff")
	}
	return b.String()
}

var operatorActions = map[string]string{
	"deploy": "Deploy image", "capture": "Capture image", "multicast": "Join multicast session",
}

func OperatorEnabled(p models.PXESettings, action string) bool {
	return p.DeployPIN != "" && (action == "deploy" && p.ShowQuickImage || action == "capture" && p.ShowCapture || action == "multicast" && p.Extended && p.ShowMulticast)
}

// RenderOperatorMenu runs as a separate, automatically unloaded iPXE script.
// Never include the inventory or an execution ticket in the public boot script.
func RenderOperatorMenu(ctx BootContext, action, ticket string) string {
	if !OperatorEnabled(ctx.PXE, action) || ctx.Host == nil || !ctx.Host.Enabled || ticket == "" {
		return "#!ipxe\nexit 1\n"
	}
	type choice struct {
		name string
		id   int64
	}
	var options []choice
	key, endpoint := "image_id", "quick-"+action
	if action == "multicast" {
		key, endpoint = "session_id", "join-multicast"
		for _, m := range ctx.ActiveMcasts {
			if m.Status == "waiting" && m.CurrentPartition == 0 {
				options = append(options, choice{label(m.Name + " / " + m.ImageName), m.ID})
			}
		}
	} else {
		for _, img := range ctx.Images {
			if img.IsEnabled && (action == "deploy" && img.CapturedAt != nil || action == "capture" && !img.IsProtected) {
				options = append(options, choice{label(img.Name), img.ID})
			}
		}
	}
	var b strings.Builder
	line := func(format string, args ...any) { fmt.Fprintf(&b, format+"\n", args...) }
	line("#!ipxe\nmenu %s - %s", operatorActions[action], label(ctx.Host.Name))
	if len(options) == 0 {
		line("item --gap -- No eligible images or sessions available.")
	}
	line("item cancel  Back")
	for _, o := range options {
		line("item pick_%d  %s", o.id, o.name)
	}
	line("choose --timeout 60000 --default cancel target || goto cancel\ngoto ${target}")
	for _, o := range options {
		line(":pick_%d\nmenu %s - %s", o.id, operatorActions[action], o.name)
		if action == "capture" {
			line("item --gap -- Replace this image with data from %s?", label(ctx.Host.Name))
		} else {
			line("item --gap -- This will overwrite data on %s.", label(ctx.Host.Name))
		}
		line("item cancel  Cancel\nitem run_%d  Confirm %s", o.id, operatorActions[action])
		line("choose --timeout 30000 --default cancel target || goto cancel\ngoto ${target}")
		line(":run_%d\nparams\nparam ticket %s", o.id, ticket)
		line("chain --autofree %s/api/v1/ipxe/%s?mac=${boot_mac}&%s=%d##params || exit 1", ctx.ServerURL, endpoint, key, o.id)
		line("exit")
	}
	line(":cancel\nexit 0")
	return b.String()
}
