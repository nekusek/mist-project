package wol

import (
	"bytes"
	"testing"
)

func TestBuildMagicPacket(t *testing.T) {
	pkt, err := BuildMagicPacket("aa:bb:cc:dd:ee:ff")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(pkt) != 102 {
		t.Fatalf("expected 102 bytes, got %d", len(pkt))
	}
	if !bytes.Equal(pkt[:6], []byte{0xff, 0xff, 0xff, 0xff, 0xff, 0xff}) {
		t.Fatal("missing magic packet sync stream")
	}
	expectedMAC := []byte{0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff}
	for i := 0; i < 16; i++ {
		off := 6 + i*6
		if !bytes.Equal(pkt[off:off+6], expectedMAC) {
			t.Fatalf("MAC mismatch at repetition %d", i)
		}
	}
}

func TestBuildMagicPacketInvalid(t *testing.T) {
	if _, err := BuildMagicPacket("not-a-mac"); err == nil {
		t.Fatal("expected error for invalid MAC")
	}
}
