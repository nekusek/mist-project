package db

import (
	"crypto/sha256"
	"fmt"
	"regexp"
	"strings"

	"github.com/mist-project/mist/internal/models"
)

var diskName = regexp.MustCompile(`^(sd[a-z]+|vd[a-z]+|nvme[0-9]+n[0-9]+)$`)

// Match the PXE client's disk_identity. Never use an enumeration order or
// Linux device path as a persistent identifier. Old inventories lack RM/RO/TRAN,
// so the client always re-checks eligibility on the live device.
func identifyDisks(disks []models.Disk) {
	counts := make(map[string]int)
	for i := range disks {
		d := &disks[i]
		d.ID = ""
		serial, model := strings.TrimSpace(d.Serial), strings.TrimSpace(d.Model)
		if !diskName.MatchString(d.Name) || d.Size <= 0 || d.Removable || d.ReadOnly || d.Transport == "usb" || serial == "" || strings.ContainsAny(serial+model, "\r\n") {
			continue
		}
		d.ID = fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("%s\n%s\n%d\n", serial, model, d.Size))))
		counts[d.ID]++
	}
	for i := range disks {
		if counts[disks[i].ID] > 1 {
			disks[i].ID = ""
		}
	}
}
