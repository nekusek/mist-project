# Mist Project

Lightweight, modern, open-source (**GNU GPLv3**) network disk cloning and PXE/iPXE deployment system designed as a fast alternative to FOG Project for school computer labs and heterogeneous hardware.

## Features

- **Latest Hardware Support:** Client live OS built on **Linux Kernel 6.12+ LTS** with upstream `linux-firmware` (`rtl_nic/rtl8126a-*.fw`, `igc`, `nvme`, `vmd`) for **MSI PRO Z890-P WIFI** (Intel Core Ultra / Arrow Lake), PCIe Gen4/Gen5 NVMe, **Realtek RTL8126 5GbE**, and Intel I225/I226 2.5GbE.
- **iPXE Native UEFI & BIOS:** Compiles `snponly.efi` (default for UEFI 5GbE), `ipxe.efi`, and `undionly.kpxe` (Legacy BIOS).
- **Dual-NIC Smart Detection:** Passes `BOOTIF=${netX/mac}` from iPXE to initramfs and checks link `carrier == 1` so workstations never hang on disconnected NICs.
- **Unicast & Multicast:**
  - **Unicast:** `partclone` + `zstd` streamed directly over HTTP.
  - **Multicast:** Full `udpcast` (`udp-sender` / `udp-receiver`) session management with `--min-receivers`, `--max-wait`, `--max-bitrate`, `--ttl`, interface selection, and live WebSocket telemetry.
  - **Storage & Filesystems:** NVMe, SATA, GPT/MBR, NTFS, ext2/3/4, XFS, Btrfs, and automatic partition expansion on larger disks.
- **Lab / Room Management:** Group hosts by classroom, one-click **Wake-on-LAN (WoL)** for an entire room, room default image, and room-wide Multicast deploy.
- **Multi-Distro Server:** Single static Go binary (`CGO_ENABLED=0`) + embedded React/Tailwind Web UI + SQLite (WAL), supporting `systemd` and `OpenRC` across **Debian 13**, **Ubuntu Server**, **Alpine Linux**, **Arch Linux**, and **RHEL / Rocky / AlmaLinux / Fedora**.
- **Auto-Update:** Built-in Web UI and CLI (`mist update`) updater with SHA256 verification against GitHub Releases.

## Quick Install

Run on a supported Linux server (`amd64` or `arm64`):

```sh
curl -sSL https://raw.githubusercontent.com/nekusek/mist-project/main/scripts/install.sh | sudo sh
```

The interactive TUI installer configures:
1. Primary NIC, server IP, HTTP port, and storage paths
2. `dnsmasq` in **ProxyDHCP** mode (coexists safely with your existing school DHCP server)
3. Initial Web UI administrator account
4. `systemd` or `OpenRC` services, firewall rules (`ufw` / `firewalld`), SELinux contexts, and optional daily auto-update timer

## School Network & Multicast Setup

Before deploying to full computer labs, review [deploy/docs/multicast-igmp.md](deploy/docs/multicast-igmp.md) for managed switch configuration (**IGMP Snooping**, **IGMP Querier**, **Fast-Leave**, **RSTP PortFast**, and multi-VLAN TTL/PIM-SM).

## Building from Source

### Server + Web UI

```sh
cd web && npm ci && npm run build && cd ..
CGO_ENABLED=0 go build -ldflags="-s -w" -o mist ./cmd/mist
```

### Client Boot Artifacts (iPXE + Kernel 6.12 LTS + Alpine Initramfs)

```sh
./client/build-all.sh
```

### Creating a Release

Tagging `v*.*.*` triggers `.github/workflows/release.yml`, building static server binaries, static `udp-sender`, iPXE binaries, Linux 6.12 LTS kernel, initramfs, and `checksums.txt` on GitHub Releases:

```sh
git tag v0.1.0
git push origin v0.1.0
```

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
