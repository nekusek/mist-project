package api

import (
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/mist-project/mist/internal/multicast"
)

var hostPrefix = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9-]{0,8}$")

func validSetting(key, value string) bool {
	inRange := func(min, max int) bool {
		n, err := strconv.Atoi(value)
		return err == nil && n >= min && n <= max && strconv.Itoa(n) == value
	}
	switch key {
	case "max_active_tasks":
		return inRange(1, 1000)
	case "mcast_group_start":
		return value == "all" || value == "minimum"
	case "mcast_min_receivers":
		return inRange(1, 4096)
	case "mcast_max_wait_sec":
		return inRange(10, 3600)
	case "mcast_ttl":
		return inRange(1, 255)
	case "mcast_interface":
		if value == "" {
			return true
		}
		ifc, err := net.InterfaceByName(value)
		return err == nil && ifc.Flags&net.FlagUp != 0
	case "mcast_max_bitrate":
		return multicast.ValidBitrate(value)
	case "mcast_addr":
		a, err := netip.ParseAddr(value)
		return err == nil && a.Is4() && a.As4()[0] == 239
	case "wol_broadcast":
		a, err := netip.ParseAddr(value)
		return err == nil && a.Is4() && (a.IsGlobalUnicast() || value == "255.255.255.255")
	case "session_hours":
		return inRange(1, 168)
	case "registration_mode":
		return value == "all" || value == "known" || value == "disabled"
	case "host_prefix":
		return hostPrefix.MatchString(value)
	case "dual_boot":
		return value == "windows" || value == "ubuntu"
	case "image_zstd":
		return inRange(1, 19)
	case "image_layout":
		return value == "gpt" || value == "mbr"
	case "image_os":
		return value == "windows" || value == "linux" || value == "other"
	}
	return false
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	var req map[string]string
	if err := decodeJSON(r, &req); err != nil || len(req) == 0 {
		writeError(w, 400, "Invalid settings")
		return
	}
	keys := make([]string, 0, len(req))
	for k, v := range req {
		if k != "public_url" && !validSetting(k, v) {
			writeError(w, 400, "Invalid setting: "+k)
			return
		}
		keys = append(keys, k)
	}
	sort.Strings(keys)
	// Validate every field before touching mist.ipxe or the settings table.
	s.cfgMu.Lock()
	defer s.cfgMu.Unlock()
	oldURL := s.cfg.PublicURL
	url, hasURL := req["public_url"]
	delete(req, "public_url")
	changed := hasURL && strings.TrimRight(url, "/") != oldURL
	if changed {
		if err := s.setPublicURLLocked(url); err != nil {
			writeError(w, 400, err.Error())
			return
		}
	}
	if err := s.store.SetSettings(req); err != nil {
		if changed && s.setPublicURLLocked(oldURL) != nil {
			writeError(w, 500, "Could not restore server URL after database error")
			return
		}
		writeError(w, 500, "Could not save settings")
		return
	}
	s.store.AddAuditLog(currentUsername(r), "settings_update", "Mist", strings.Join(keys, ", "), r.RemoteAddr)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// Only report the files used by Mist. The TFTP root may contain unrelated files.
func (s *Server) handleBootStatus(w http.ResponseWriter, r *http.Request) {
	s.cfgMu.RLock()
	cfg := *s.cfg
	s.cfgMu.RUnlock()
	type bootFile struct {
		Name     string `json:"name"`
		Size     int64  `json:"size"`
		Modified int64  `json:"modified"`
	}
	var files []bootFile
	for _, name := range []string{"mist.ipxe", "snponly.efi", "snponly-usb.efi", "ipxe.efi", "undionly.kpxe", "vmlinuz-mist", "initramfs-mist.cpio.zst"} {
		f := bootFile{Name: name}
		if info, err := os.Lstat(filepath.Join(cfg.TFTPDir, name)); err == nil && info.Mode().IsRegular() {
			f.Size = info.Size()
			f.Modified = info.ModTime().Unix()
		}
		files = append(files, f)
	}
	writeJSON(w, 200, map[string]any{
		"files": files, "mode": cfg.PXEMode, "interface": cfg.PXEIface, "tftp": cfg.TFTPDir,
		"dhcp_start": cfg.DHCPStart, "dhcp_end": cfg.DHCPEnd, "gateway": cfg.DHCPGateway, "dns": cfg.DHCPDNS,
		"mcast_port": cfg.McastBasePort,
	})
}
