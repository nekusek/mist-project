# School Network Configuration Guide: Multicast, IGMP Snooping & PXE

Deploying disk images via Multicast (`udpcast`) to 20–30 workstations simultaneously can saturate a school network if Layer 2 switches treat multicast traffic as unknown broadcast. Follow these recommendations for fast, reliable deployments.

## 1. Managed Switches: IGMP Snooping & Querier

1. **Enable IGMP Snooping (v2/v3)** on all access switches and lab VLANs so multicast packets are forwarded only to ports participating in the `udpcast` session (rather than flooding every classroom and Wi-Fi AP).
2. **Enable IGMP Snooping Querier** on at least one switch (or the VLAN L3 router/SVI) per lab VLAN. Without an active Querier, switches drop multicast group memberships after ~260 seconds and transmissions stall mid-image.
3. **Enable Fast-Leave (Immediate Leave)** on access ports connected to student PCs so ports stop receiving multicast immediately when a machine finishes or reboots.
4. **Disable Unregistered Multicast Flooding** (Drop Unknown Multicast) on non-lab uplinks if your switch supports it.

## 2. Spanning Tree (STP / RSTP) & 2.5GbE/5GbE Link Negotiation

Modern 2.5GbE and 5GbE NICs (such as **Realtek RTL8126 5GbE** on MSI PRO Z890-P WIFI) take slightly longer to complete PHY autonegotiation after power-on or Wake-on-LAN.
- Enable **PortFast / RSTP Edge Port (`admin-edge`)** on every workstation port. Without PortFast, a switch blocks forwarding for 30–50 seconds after link-up, causing iPXE DHCP timeouts.
- Mist's embedded `chain.ipxe` automatically retries DHCP if link negotiation is still in progress.

## 3. Multicast Across VLANs (TTL & Bitrate Limit)

- **Same VLAN (Server & Lab in one broadcast domain):** Keep `TTL = 1`.
- **Routed Across Lab VLANs:** Set `TTL = 4` (or higher based on router hops) in Mist's Multicast modal or Settings, and ensure **PIM Sparse Mode (PIM-SM)** / IGMP Proxy is enabled on the core router between the server VLAN and lab VLANs.
- **Bitrate Limiting (`--max-bitrate`):** On mixed 1GbE / 5GbE labs or shared 1GbE uplinks, cap Multicast bitrate (e.g. `850m` on 1GbE uplinks) in Mist so a single lab deploy does not starve VoIP or teacher traffic.

## 4. Dual-NIC Workstations (5GbE + 1GbE)

- Mist passes `BOOTIF=${netX/mac}` from iPXE (`snponly.efi` / `undionly.kpxe`) into the Linux 6.12+ kernel.
- During boot, `net-detect.sh` checks `/sys/class/net/<iface>/carrier == 1` and matches `BOOTIF` before running DHCP, avoiding hangs on unplugged ports.
- If a workstation has both ports connected, Mist prefers the `BOOTIF` interface used during PXE boot (or the fastest active link speed).

## 5. Wake-on-LAN Across VLANs

- Standard WoL (`255.255.255.255:9`) works within the server's own subnet.
- For labs on separate VLANs, configure the room's **WoL Broadcast IP** to the lab subnet broadcast address (e.g., `10.10.101.255` for `10.10.101.0/24`) and permit **UDP Directed Broadcast** on the router ACL only from the Mist server IP to UDP port 9.

## 6. ProxyDHCP & Required Ports

Mist uses `dnsmasq` in **ProxyDHCP** mode so it never conflicts with your existing school DHCP server (router, Windows Server, Kea, or pfSense). Ensure the following ports are open on the Mist server firewall:

| Port / Protocol | Service | Purpose |
| :--- | :--- | :--- |
| `67/udp`, `4011/udp` | `dnsmasq` | ProxyDHCP discovery & PXE boot options |
| `69/udp` | `dnsmasq` | TFTP delivery of `snponly.efi`, `ipxe.efi`, `undionly.kpxe` |
| `8080/tcp` (or custom) | `mist` | Web UI, REST API, WebSockets, iPXE HTTP boot & Unicast streaming |
| `9000-9100/udp` | `udp-sender` | Multicast data & control ports |
