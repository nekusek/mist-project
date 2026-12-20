package config

import (
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"path/filepath"
	"regexp"
)

func (c *Config) DNSMasq() (string, error) {
	u, err := url.Parse(c.PublicURL)
	if err != nil {
		return "", err
	}
	ip, err := netip.ParseAddr(u.Hostname())
	if err != nil || !ip.Is4() || !ip.IsGlobalUnicast() {
		return "", fmt.Errorf("managed PXE requires an IPv4 address")
	}
	iface, err := net.InterfaceByName(c.PXEIface)
	if err != nil {
		return "", err
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return "", err
	}
	for _, a := range addrs {
		prefix, e := netip.ParsePrefix(a.String())
		if e == nil && prefix.Addr() == ip {
			return c.renderDNS(prefix)
		}
	}
	return "", fmt.Errorf("public address %s is not assigned to %s", ip, c.PXEIface)
}

func (c *Config) renderDNS(prefix netip.Prefix) (string, error) {
	if !regexp.MustCompile("^[a-zA-Z0-9._-]+$").MatchString(c.PXEIface) || !regexp.MustCompile("^/[a-zA-Z0-9._/-]+$").MatchString(c.TFTPDir) || filepath.Clean(c.TFTPDir) != c.TFTPDir {
		return "", fmt.Errorf("unsafe TFTP path or interface")
	}
	ip := prefix.Addr()
	conf := fmt.Sprintf("port=0\ninterface=%s\nbind-interfaces\nenable-tftp\ntftp-root=%s\n", c.PXEIface, c.TFTPDir)
	switch c.PXEMode {
	case "external":
		return conf, nil
	case "proxy":
		conf += fmt.Sprintf("dhcp-range=%s,proxy\n", ip)
		conf += "pxe-service=x86PC,\"Mist BIOS\",undionly.kpxe\npxe-service=BC_EFI,\"Mist UEFI\",snponly.efi\npxe-service=X86-64_EFI,\"Mist UEFI\",snponly.efi\n"
	case "dhcp":
		lo, _ := netip.ParseAddr(c.DHCPStart)
		hi, _ := netip.ParseAddr(c.DHCPEnd)
		if !prefix.Contains(lo) || !prefix.Contains(hi) || lo.Compare(hi) > 0 || lo == prefix.Masked().Addr() || !prefix.Contains(hi.Next()) || lo.Compare(ip) <= 0 && hi.Compare(ip) >= 0 {
			return "", fmt.Errorf("invalid DHCP pool or overlaps server IP")
		}
		conf += fmt.Sprintf("dhcp-range=%s,%s,1h\n", lo, hi)
		// Empty options suppress dnsmasq's default of advertising itself.
		for _, opt := range []struct{ name, value string }{
			{"router", c.DHCPGateway}, {"dns-server", c.DHCPDNS},
		} {
			conf += "dhcp-option=option:" + opt.name
			if opt.value != "" {
				addr, err := netip.ParseAddr(opt.value)
				if err != nil || !addr.Is4() || !addr.IsGlobalUnicast() ||
					(lo.Compare(addr) <= 0 && addr.Compare(hi) <= 0) ||
					(opt.name == "router" && !prefix.Contains(addr)) ||
					(prefix.Contains(addr) && (addr == prefix.Masked().Addr() || !prefix.Contains(addr.Next()))) {
					return "", fmt.Errorf("invalid DHCP %s address or overlaps pool", opt.name)
				}
				conf += "," + addr.String()
			}
			conf += "\n"
		}
		conf += "dhcp-leasefile=/var/lib/mist/dhcp.leases\n"
	default:
		return "", fmt.Errorf("expected external, proxy or dhcp")
	}
	conf += "dhcp-match=set:efi,option:client-arch,7\ndhcp-match=set:efi,option:client-arch,9\ndhcp-match=set:bios,option:client-arch,0\n"
	return conf + fmt.Sprintf("dhcp-boot=tag:efi,snponly.efi,,%s\ndhcp-boot=tag:bios,undionly.kpxe,,%s\n", ip, ip), nil
}
