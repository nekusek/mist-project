package config

import (
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNetwork(t *testing.T) {
	c := Default()
	c.PXEIface = "enp2s0"
	p := netip.MustParsePrefix("192.0.2.1/24")
	c.PXEMode = "external"
	if v, e := c.renderDNS(p); e != nil || strings.Contains(v, "dhcp-") {
		t.Fatal(v, e)
	}
	c.PXEMode = "proxy"
	if v, e := c.renderDNS(p); e != nil || !strings.Contains(v, "snponly.efi,,192.0.2.1") {
		t.Fatal(v, e)
	}
	c.PXEMode = "dhcp"
	c.DHCPStart, c.DHCPEnd = "192.0.2.2", "192.0.2.254"
	if _, e := c.renderDNS(p); e != nil {
		t.Fatal(e)
	}
	for _, ip := range []string{"192.0.2.255", "192.0.2.1", "192.0.3.15", ""} {
		c.DHCPEnd = ip
		if _, e := c.renderDNS(p); e == nil {
			t.Fatal(ip)
		}
	}
}
func TestPreserveOverrides(t *testing.T) {
	file := filepath.Join(t.TempDir(), "config.json")
	if e := os.WriteFile(file, []byte(`{"future":true,"data_dir":"/srv/mist"}`), 0600); e != nil {
		t.Fatal(e)
	}
	t.Setenv("MIST_JWT_SECRET", "ephemeral")
	c, e := Load(file)
	if e != nil || c.ImagesDir != "/srv/mist/images" {
		t.Fatal(e)
	}
	if e = c.Save(false); e != nil {
		t.Fatal(e)
	}
	raw, _ := os.ReadFile(file)
	if !strings.Contains(string(raw), "future") || strings.Contains(string(raw), "ephemeral") {
		t.Fatal("lost unknown field or persisted environment")
	}
	c.PublicURL = "http://example.test:18080"
	if c.Validate() == nil {
		t.Fatal("port mismatch")
	}
}

func TestDHCPOptions(t *testing.T) {
	c := Default()
	c.PXEIface, c.PXEMode = "ens18", "dhcp"
	c.DHCPStart, c.DHCPEnd = "192.0.2.20", "192.0.2.100"
	p := netip.MustParsePrefix("192.0.2.2/24")
	if s, err := c.renderDNS(p); err != nil || !strings.Contains(s, "option:router\ndhcp-option=option:dns-server\n") {
		t.Fatal(s, err)
	}
	c.DHCPGateway, c.DHCPDNS = "192.0.2.1", "198.51.100.10"
	if s, err := c.renderDNS(p); err != nil || !strings.Contains(s, "option:router,192.0.2.1\ndhcp-option=option:dns-server,198.51.100.10\n") {
		t.Fatal(s, err)
	}
	for _, bad := range []string{"192.0.2.20", "192.0.2.255", "198.51.100.1", "127.0.0.1", "0.0.0.0", "192.0.2.1\nport=53"} {
		c.DHCPGateway = bad
		if _, err := c.renderDNS(p); err == nil {
			t.Fatal(bad)
		}
	}
	c.DHCPGateway = ""
	for _, bad := range []string{"::1", "192.0.2.100", "192.0.2.5,192.0.2.6"} {
		c.DHCPDNS = bad
		if _, err := c.renderDNS(p); err == nil {
			t.Fatal(bad)
		}
	}
}
