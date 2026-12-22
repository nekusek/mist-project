<p align="center">
  <img src="deploy/docs/screens/mist.svg" width="100%" alt="Mist — PXE, unicast and multicast">
</p>

<h1 align="center">Disk imaging for school computer labs</h1>

<p align="center">
  Capture a reference PC once. Restore a workstation from its PXE menu<br>
  or send the same image to a whole room from your browser.
</p>

<p align="center">
  <a href="README.pl.md"><strong>Polski</strong></a> &nbsp; · &nbsp;
  <a href="#quick-start">Quick start</a> &nbsp; · &nbsp;
  <a href="deploy/docs/operations-en.md">Operator guide</a> &nbsp; · &nbsp;
  <a href="https://github.com/nekusek/mist-project/releases/tag/lab-a4936e4">Lab release</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="deploy/docs/screens/overview-en-dark.png">
  <img src="deploy/docs/screens/overview-en-light.png" width="100%" alt="Mist dashboard showing two PCs receiving a multicast image, an individual restore and available storage">
</picture>

<p align="center"><sub>Demo data · English and Polish interface · <a href="deploy/docs/screens/overview-en-light.png">Light</a> / <a href="deploy/docs/screens/overview-en-dark.png">Dark</a></sub></p>

## From one PC to a whole lab

| What you need | What to do in Mist |
| --- | --- |
| Save a working setup | Register the reference PC, assign an image and choose **Capture image**. Mist compresses the data with Zstandard and verifies it with SHA-256. |
| Restore one PC | Choose **Deploy image** at boot or queue a restore from **Computers**. Restore the whole disk or a matching partition. |
| Restore PCs as they come online | Select a group and choose **Deploy to group**. Each PC gets its own unicast transfer. |
| Restore a room together | Choose **Multicast**. Mist waits for receivers, then sends one shared stream per partition using udpcast. |
| Add image storage | Mount a drive on the server and register an empty directory in **Disk images → Add storage**. Existing images stay where they are. |

<details>
<summary><strong>See the PXE menu and restore a PC at the keyboard</strong></summary>

<p align="center"><img src="deploy/docs/screens/pxe-menu.png" width="560" alt="Mist UEFI menu with Windows, Ubuntu, deployment and registration"></p>

On a registered PC, choose **Deploy image**, enter the separate PXE password and press <kbd>Ctrl</kbd> + <kbd>X</kbd>. Select a captured image and check the target before confirming. **Restoring overwrites the selected disk or partition.** Jobs approved in the console can run unattended.

</details>

## Quick start

> [!WARNING]
> This is a lab build. Start on an isolated VLAN with a spare PC and separate backups. Default HTTP and multicast traffic is unencrypted.

Use a fresh **Debian 13 amd64** server with systemd, a stable IPv4 address, Git and internet access. The installer downloads the [prebuilt server, console and PXE client](https://github.com/nekusek/mist-project/releases/tag/lab-a4936e4) and checks their SHA-256 hashes.

```bash
git clone --branch main https://github.com/nekusek/mist-project.git
cd mist-project
sudo bash install.sh
```

To preview the configuration without making changes, run `bash install.sh --plan` before installation.

1. **Network** — Choose your language and confirm the server address. Use `external` if OPNsense provides DHCP and PXE options, or `proxy` if Mist should supply only PXE options. Use `dhcp` only on an isolated network with no other DHCP server.
2. **First sign-in** — Save the one-time code printed in the terminal. Open the console URL, sign in with `mist` / `password`, enter the code and choose a new password.
3. **First boot** — Set a separate staff password under **Mist Configuration → PXE menu**. In `lab-a4936e4`, open **PXE menu** directly. Boot the reference PC over the network and register it. For external DHCP, point `next-server` at Mist and use `snponly.efi` for x64 UEFI or `undionly.kpxe` for legacy BIOS.

**Already running Mist?** [Check supported upgrades and backup steps](deploy/docs/operations-en.md#upgrade).

## Compatibility and documentation

Mist runs a Go server with an embedded React console and a SQLite database. The x86-64 client boots through iPXE into Linux 6.12 LTS. Automatic selection requires one writable fixed disk. The server supports [separate capture and deployment disks](deploy/docs/operations-en.md#disk-selection) per computer. Each job images one disk or partition. Shrinking is unsupported.

Lab tests covered ext4 restores and a two-receiver multicast session in QEMU. Test your own hardware, images and switch configuration before deploying to a class.

- [Installation, upgrades and building from source](deploy/docs/operations-en.md)
- [PXE, multicast and IGMP troubleshooting (Polish)](deploy/docs/multicast-igmp.md)
- [Test results and known limitations (Polish)](deploy/docs/validation.md)

[GNU GPL v3.0](LICENSE) · [Report an issue](https://github.com/nekusek/mist-project/issues)
