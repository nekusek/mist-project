package api

import (
	"math"
	"testing"
	"time"

	"github.com/mist-project/mist/internal/models"
)

func TestDeployRange(t *testing.T) {
	m := &models.ImageManifest{Partitions: []models.ImagePartition{
		{Number: 3, FileName: "p3.partclone.zst", CompressedBytes: 151},
		{Number: 1, FileName: "p1.partclone.zst", CompressedBytes: 800},
		{Number: 4, FileName: "p4.partclone.zst", CompressedBytes: 49},
	}}
	offset, total := deployRange(m, "p1.partclone.zst", 800)
	if offset != 151 || total != 1000 {
		t.Fatal(offset, total)
	}
	pct, eta := deployProgress(offset+400, total, 100)
	if pct != 55.1 || eta != 5 {
		t.Fatal(pct, eta)
	}
	pct, eta = deployProgress(offset, total, 0)
	if pct != 15.1 || eta != 0 {
		t.Fatal(pct, eta)
	}
	for _, name := range []string{"partition_table.sfdisk", "mbr_backup.bin", "p1.partclone.zst"} {
		if _, n := deployRange(m, name, 999); n != 0 {
			t.Fatal(name, n)
		}
	}
	m.Partitions = m.Partitions[2:]
	if off, n := deployRange(m, "p4.partclone.zst", 49); off != 0 || n != 49 {
		t.Fatal(off, n)
	}
	m.Partitions = append(m.Partitions, models.ImagePartition{CompressedBytes: math.MaxInt64})
	if _, n := deployRange(m, "p4.partclone.zst", 49); n != 0 {
		t.Fatal("overflow", n)
	}
}

func TestRecentTransferRate(t *testing.T) {
	start := time.Now()
	s := transferSample{at: start}
	if s.rate(start.Add(time.Millisecond), 42) != -1 || s.rate(start.Add(time.Second), 100) != 100 ||
		s.rate(start.Add(3*time.Second), 150) != 25 {
		t.Fatal(s)
	}
}
