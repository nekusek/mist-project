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
