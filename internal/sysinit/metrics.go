package sysinit

import (
	"context"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/ws"
)

type Metrics struct {
	CPU       *float64 `json:"cpu"`
	Total     int64    `json:"ram_total"`
	Used      int64    `json:"ram_used"`
	Interface string   `json:"interface"`
}
type Sampler struct {
	mu      sync.RWMutex
	current Metrics
}

func (s *Sampler) Snapshot() Metrics { s.mu.RLock(); defer s.mu.RUnlock(); return s.current }
func read(path string) string        { b, _ := os.ReadFile(path); return strings.TrimSpace(string(b)) }
func number(s string) int64          { v, _ := strconv.ParseInt(s, 10, 64); return v }
func stats(iface string) (Metrics, int64, int64, int64) {
	var m Metrics
	var total, idle, traffic int64
	if f := strings.Fields(strings.SplitN(read("/proc/stat"), "\n", 2)[0]); len(f) >= 9 {
		for _, v := range f[1:9] {
			total += number(v)
		}
		idle = number(f[4]) + number(f[5])
	}
	var available int64
	for _, line := range strings.Split(read("/proc/meminfo"), "\n") {
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		switch f[0] {
		case "MemTotal:":
			m.Total = number(f[1]) * 1024
		case "MemAvailable:":
			available = number(f[1]) * 1024
		}
	}
	if available > 0 {
		m.Used = m.Total - available
	}
	m.Interface = iface
	for _, line := range strings.Split(read("/proc/net/dev"), "\n") {
		name, data, ok := strings.Cut(line, ":")
		name = strings.TrimSpace(name)
		if !ok || name == "lo" || iface != "" && name != iface {
			continue
		}
		f := strings.Fields(data)
		if len(f) > 8 {
			traffic += number(f[0]) + number(f[8])
		}
	}
	return m, total, idle, traffic
}
func (s *Sampler) Run(ctx context.Context, hub *ws.Hub, iface string) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	_, total, idle, bytes := stats(iface)
	then := time.Now()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-tick.C:
			m, t, i, b := stats(iface)
			if t > total {
				v := 100 * float64(t-total-(i-idle)) / float64(t-total)
				m.CPU = &v
			}
			s.mu.Lock()
			s.current = m
			s.mu.Unlock()
			rate := int64(float64(max(b-bytes, 0)) / now.Sub(then).Seconds())
			hub.RecordBandwidth(rate)
			hub.Broadcast("sample", struct {
				Metrics Metrics               `json:"metrics"`
				Point   models.BandwidthPoint `json:"point"`
			}{m, models.BandwidthPoint{Timestamp: now.Unix(), BytesSec: rate}})
			total, idle, bytes, then = t, i, b, now
		}
	}
}

type Diagnostic struct {
	Name      string `json:"name"`
	Up        bool   `json:"up"`
	Multicast bool   `json:"multicast"`
	Carrier   string `json:"carrier"`
	Speed     int64  `json:"speed"`
	Drops     int64  `json:"drops"`
}

func Diagnostics(origin string) map[string]any {
	bin, err := exec.LookPath("udp-sender")
	u, _ := url.Parse(origin)
	var interfaces []Diagnostic
	var local bool
	ifaces, _ := net.Interfaces()
	for _, i := range ifaces {
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			ip, _, _ := net.ParseCIDR(a.String())
			if u != nil && ip.Equal(net.ParseIP(u.Hostname())) {
				local = true
			}
		}
		if i.Flags&net.FlagLoopback != 0 {
			continue
		}
		p := filepath.Join("/sys/class/net", i.Name)
		interfaces = append(interfaces, Diagnostic{i.Name, i.Flags&net.FlagUp != 0, i.Flags&net.FlagMulticast != 0, read(p + "/carrier"), number(read(p + "/speed")), number(read(p + "/statistics/tx_dropped"))})
	}
	return map[string]any{"sender": bin, "installed": err == nil, "interfaces": interfaces, "igmp": read("/proc/net/igmp"), "origin": origin, "local_ip": local}
}
