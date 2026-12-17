# Mist Project

Lightweight, modern, open-source (GNU GPLv3) network disk cloning and PXE/iPXE deployment system designed as a fast alternative to FOG Project for school computer labs and heterogeneous hardware.

## Highlights

- **Modern Hardware Ready:** Built around Linux Kernel 6.12+ LTS with full `linux-firmware` for Intel Z890 (Arrow Lake), PCIe Gen4/Gen5 NVMe, Realtek RTL8126 5GbE, and Intel I225/I226 2.5GbE, plus `snponly.efi` / `ipxe.efi` / `undionly.kpxe`.
- **Dual-NIC Smart Boot:** Passes `BOOTIF=${netX/mac}` from iPXE and verifies link carrier (`carrier == 1`) so clients never hang on disconnected ports.
- **Unicast & Multicast:** Streaming `partclone` + `zstd` over HTTP for Unicast, and `udpcast` (`udp-sender` / `udp-receiver`) with configurable `--min-receivers`, `--max-wait`, `--max-bitrate`, `--ttl`, and live WebSocket progress for Multicast.
- **Lab & Room Management:** Group hosts by lab/room, one-click Wake-on-LAN (WoL), default room images, and room-wide Multicast deploy.
- **Multi-Distro Support:** Single static Go binary + embedded React UI + SQLite (WAL), supporting `systemd` and `OpenRC` across Debian 13, Ubuntu Server, Alpine Linux, Arch Linux, and RHEL/Rocky/Alma/Fedora.

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
