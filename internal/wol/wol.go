package wol

import (
	"fmt"
	"net"
)

func BuildMagicPacket(macAddr string) ([]byte, error) {
	hw, err := net.ParseMAC(macAddr)
	if err != nil {
		return nil, fmt.Errorf("invalid MAC %q: %w", macAddr, err)
	}
	if len(hw) != 6 {
		return nil, fmt.Errorf("unsupported MAC length for %q", macAddr)
	}

	packet := make([]byte, 102)
	for i := 0; i < 6; i++ {
		packet[i] = 0xFF
	}
	for i := 0; i < 16; i++ {
		copy(packet[6+i*6:], hw)
	}
	return packet, nil
}

func Send(macAddr, broadcastIP string) error {
	packet, err := BuildMagicPacket(macAddr)
	if err != nil {
		return err
	}
	if broadcastIP == "" {
		broadcastIP = "255.255.255.255"
	}

	dst, err := net.ResolveUDPAddr("udp4", net.JoinHostPort(broadcastIP, "9"))
	if err != nil {
		return err
	}
	conn, err := net.DialUDP("udp4", nil, dst)
	if err != nil {
		return err
	}
	defer conn.Close()

	_, err = conn.Write(packet)
	return err
}
