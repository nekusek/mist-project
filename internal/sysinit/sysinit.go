package sysinit

import (
	"errors"
	"net"
	"os"
	"os/exec"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

type InitSystem string

const (
	InitSystemd InitSystem = "systemd"
	InitOpenRC  InitSystem = "openrc"
	InitUnknown InitSystem = "unknown"
)

func DetectInit() InitSystem {
	if _, err := os.Stat("/run/systemd/system"); err == nil {
		return InitSystemd
	}
	if _, err := os.Stat("/sbin/openrc"); err == nil {
		return InitOpenRC
	}
	if _, err := os.Stat("/run/openrc"); err == nil {
		return InitOpenRC
	}
	return InitUnknown
}

func IsServiceActive(name string) bool {
	switch DetectInit() {
	case InitSystemd:
		return exec.Command("systemctl", "is-active", "--quiet", name).Run() == nil
	case InitOpenRC:
		return exec.Command("rc-service", name, "status").Run() == nil
	default:
		return exec.Command("pgrep", "-x", name).Run() == nil
	}
}

func RestartService(name string) error {
	switch DetectInit() {
	case InitSystemd:
		return exec.Command("systemctl", "--no-block", "restart", name).Run()
	case InitOpenRC:
		return exec.Command("rc-service", name, "restart").Start()
	default:
		return errors.New("no supported service manager")
	}
}

func CheckHostServices(tftpDir string, activeMulticast bool) []models.ServiceStatus {
	dnsmasqUp := IsServiceActive("mist-pxe") || IsServiceActive("dnsmasq")
	tftpDetail := "TFTP dir ready"
	if _, err := os.Stat(tftpDir + "/mist.ipxe"); err != nil {
		tftpDetail = "mist.ipxe missing"
	}

	mcastDetail := "idle"
	if activeMulticast {
		mcastDetail = "session active"
	}
	if _, err := exec.LookPath("udp-sender"); err != nil {
		mcastDetail = "udp-sender not found"
	}

	return []models.ServiceStatus{
		{Name: "http", Active: true, Detail: "API & Image Streamer"},
		{Name: "dnsmasq", Active: dnsmasqUp, Detail: "Local process"},
		{Name: "boot files", Active: tftpDetail == "TFTP dir ready", Detail: tftpDetail},
		{Name: "multicast", Active: activeMulticast, Detail: mcastDetail},
	}
}

type NetInterfaceInfo struct {
	Name      string   `json:"name"`
	MAC       string   `json:"mac"`
	Addresses []string `json:"addresses"`
	Up        bool     `json:"up"`
}

func ListInterfaces() ([]NetInterfaceInfo, error) {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil, err
	}
	var out []NetInterfaceInfo
	for _, iface := range ifaces {
		if iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		var addrs []string
		if rawAddrs, err := iface.Addrs(); err == nil {
			for _, a := range rawAddrs {
				addrs = append(addrs, a.String())
			}
		}
		out = append(out, NetInterfaceInfo{
			Name:      iface.Name,
			MAC:       strings.ToLower(iface.HardwareAddr.String()),
			Addresses: addrs,
			Up:        iface.Flags&net.FlagUp != 0,
		})
	}
	return out, nil
}
