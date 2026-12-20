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

func renderMenu(ctx BootContext) string {
	p := ctx.PXE
	if p.MenuTitle == "" {
		p.MenuTitle = "Mist Project Boot Console"
	}
	if p.TimeoutSec == 0 {
		p.TimeoutSec = 8
	}
	if p.DefaultItem == "" {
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
	titles := map[string]string{"local": "Boot from local disk", "quickreg": "Quick host registration", "fullreg": "Full host registration", "inventory": "Update hardware inventory", "netinfo": "Network diagnostics", "disk": "Disk information", "shell": "Troubleshooting shell", "reboot": "Reboot", "poweroff": "Power off"}
	if p.ShowDiag {
		titles["diag"] = "Hardware diagnostics"
	}
	type choice struct {
		action, title, idKey string
		id                   int64
	}
	choices := map[string][]choice{}
	if p.DeployPIN != "" {
		for _, img := range ctx.Images {
			if !img.IsEnabled {
				continue
			}
			if p.ShowQuickImage && img.CapturedAt != nil {
				choices["menu_deploy"] = append(choices["menu_deploy"], choice{"deploy", label(img.Name), "image_id", img.ID})
			}
			if p.ShowCapture && !img.IsProtected {
				choices["menu_capture"] = append(choices["menu_capture"], choice{"capture", label(img.Name), "image_id", img.ID})
			}
		}
		for _, ms := range ctx.ActiveMcasts {
			if p.ShowMulticast && ms.Status == "waiting" && ms.CurrentPartition == 0 {
				choices["menu_multicast"] = append(choices["menu_multicast"], choice{"multicast", label(ms.Name + " / " + ms.ImageName), "session_id", ms.ID})
			}
		}
	}
	for id := range choices {
		titles[id] = map[string]string{"menu_deploy": "Deploy image", "menu_capture": "Capture disk image", "menu_multicast": "Join multicast session"}[id] + "  [PIN]"
	}
	// Keep the entry discoverable on a fresh server, without exposing image
	// names or issuing unauthenticated tasks. Respect an explicit opt-out.
	if p.ShowQuickImage {
		titles["menu_deploy"] = "Deploy image"
		if p.DeployPIN != "" {
			titles["menu_deploy"] += "  [PIN]"
		}
	}
	order := items
	if p.Order != "" {
		order = strings.Split(p.Order, ",")
	}
	for _, id := range order {
		if title := titles[id]; title != "" {
			line("item %s  %s", id, title)
		}
	}
	line("choose --default %s --timeout %d selected || goto local\ngoto ${selected}", p.DefaultItem, p.TimeoutSec*1000)
	line(":local\niseq ${platform} efi && exit 0 || sanboot --no-describe --drive 0x80 || exit 0")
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
		opts := choices[id]
		if id == "menu_deploy" && p.ShowQuickImage {
			reason := ""
			switch {
			case ctx.Host == nil || !ctx.Host.Enabled:
				reason = "Register or enable this host before deploying."
			case p.DeployPIN == "":
				reason = "Set a PIN in Mist under PXE Menu before deploying."
			case len(opts) == 0:
				reason = "No captured images available. Capture and enable an image in Mist."
			}
			if reason != "" {
				line(":%s\nmenu Deploy image\nitem --gap -- %s", id, reason)
				line("item menu  Back")
				if ctx.Host == nil {
					line("item quickreg  Quick host registration")
					line("item fullreg  Full host registration")
				}
				line("choose target || goto menu\ngoto ${target}")
				continue
			}
		}
		if len(opts) == 0 {
			continue
		}
		line(":%s\nmenu %s\nitem menu  Back", id, titles[id])
		for _, opt := range opts {
			line("item %s_%d  %s", opt.action, opt.id, opt.title)
		}
		line("choose target || goto menu\ngoto ${target}")
		for _, opt := range opts {
			endpoint := "quick-" + opt.action
			if opt.action == "multicast" {
				endpoint = "join-multicast"
			}
			line(":%s_%d", opt.action, opt.id)
			if opt.action == "deploy" {
				line("menu Deploy image - %s", opt.title)
				line("item --gap -- This will overwrite data on %s.", host)
				line("item menu  Cancel")
				line("item confirm_%d  Continue to PIN", opt.id)
				line("choose target || goto menu\ngoto ${target}\n:confirm_%d", opt.id)
			}
			line("form Confirm %s - %s\nitem --secret pin PIN\npresent || goto menu", opt.action, opt.title)
			line("params\nparam pin ${pin}\nclear pin\nchain %s/api/v1/ipxe/%s?mac=${boot_mac}&%s=%d##params || goto denied\nexit", ctx.ServerURL, endpoint, opt.idKey, opt.id)
		}
	}
	line(":denied\necho Authorization or task failed\nsleep 3\ngoto menu")
	line(":netinfo\nifstat\nroute\nprompt Press any key to return...\ngoto menu")
	line(":shell\nshell\ngoto menu\n:reboot\nreboot\n:poweroff\npoweroff")
	return b.String()
}
