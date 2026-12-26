# Mist installation and operations

[Project overview](../../README.md) · [Polski](operations-pl.md)

Mist is a GPLv3 network imaging server for school computer labs. Go embeds the React console, streams disk images and coordinates udpcast. SQLite stores inventory, operator accounts, jobs, schedules and the active image manifests. The x86-64 PXE client uses iPXE, Linux 6.12 LTS and an Alpine initramfs.

**This branch is for lab validation.** Deploy the server and boot files from the same build. Start on an isolated VLAN with a disposable workstation. Keep a separate backup of production images and the database.

## What works in this branch

* Register multiple NICs per workstation. Search by name, MAC or image with Ctrl+K. Inspect hardware, activity and task history. Administrators can queue work, viewers have read-only API access.
* Capture and restore a fixed disk, or restore a single matching partition without rewriting the partition table. Stream Partclone or raw data through Zstandard. Preserve previous generations and verify new captures with SHA256. Use the default directory or named, locally mounted volumes.
* Deploy to selected hosts or schedule work for all enabled hosts on this server. Named multicast sessions coordinate readiness for each partition, manage port pairs and report sender statistics and receiver state. The dashboard reads Linux counters and actual job records.
* Manage boot menus, run diagnostics, set a separate operator password for manual imaging and join a waiting multicast session. Legacy BIOS and x86-64 UEFI boot files use DHCP next-server and a generated `mist.ipxe`.

One writable fixed disk must be visible. Multi-disk mapping, shrinking, native FOG archive import, storage replication and an installed Windows/Linux management agent remain outside the working feature set. Snapin definitions and assignments do not execute software. AD joins, remote scripts and OS renaming need an authenticated agent.

## Install from a clone

Use a fresh Debian 13 amd64 VM with systemd, a stable IPv4 address, Git and Internet access. The source installer also accepts Ubuntu amd64 with systemd. Start on an isolated lab network.

```bash
git clone --branch main https://github.com/nekusek/mist-project.git
cd mist-project
sudo bash install.sh
```

Choose **1 Polski** or **2 English**. Run `bash install.sh --plan` for a read-only preview. It needs `ip` and `ss` from iproute2. Use `bash install.sh --check` for system and address detection.

* Accept the suggested OS family or select Debian/Ubuntu, RHEL/Fedora, Arch or Alpine. Mist checks the package manager before installation. Advanced setup also selects the first of 100 multicast UDP ports and, for full source builds, the number of parallel build jobs.
* Keep the current server address by default. From a local console you can set a static IPv4 address, prefix, gateway and DNS on a simple ifupdown or NetworkManager profile, or switch a simple Netplan DHCP profile to static. Verify the proposed changes. Mist saves the previous network configuration under `/var/backups/mist-network.*` and attempts rollback if activation fails or you do not confirm within 90 seconds. Avoid changing the network over SSH.
* Choose **1 external** when OPNsense provides DHCP and PXE options, or **2 proxy** when Mist should supply PXE options only. **3 dhcp** requires confirmation by typing `DHCP` and an isolated VLAN with no other DHCP service. Choose a pool that excludes the server, gateway and DNS.
* The amd64 installer downloads [Mist Lab a4936e4](https://github.com/nekusek/mist-project/releases/tag/lab-a4936e4) (about 39 MiB). It verifies the pinned SHA256 before extraction and checks each file. The server, console and PXE client are prebuilt. To rebuild everything locally, run `sudo bash install.sh --source`. This requires several GB of space and Docker, which may change firewall rules.
* The terminal keeps the choices and shows progress. Use `NO_COLOR=1` for plain colours or `MIST_PROGRESS=plain` for streaming command output. See `/var/log/mist-install.*` for logs.

**First sign-in on a fresh interactive installation.** Keep the one-time setup code printed in the terminal. Enter `mist` and `password` on the sign-in page, type the code and choose a different password (8–72 bytes). The temporary password alone cannot open a dashboard session. Complete setup on a trusted network because HTTP transmits credentials in clear text. Existing installations and accounts are preserved. For unattended installs, supply a private password via `MIST_ADMIN_PASSWORD_FILE` instead.

## Upgrade

Supported starting versions are `lab-719f270`, `lab-a5dcb3b`, `lab-disks`, `lab-6bd66fd`, `lab-9cd2b17`, `lab-042682e`, `lab-30eb5e7` and `lab-f6b1a61`.

The release updater targets `lab-a4936e4`. Existing logins, IP settings and DHCP mode stay unchanged. Local builds labelled `main-…` require a separate migration. Use the Git checkout on the installed Debian systemd server. Pause schedules, finish any pending jobs and keep workstations out of PXE during the restart.

```bash
git pull --ff-only origin main
sudo bash install.sh --update
```

This checks the previous binaries, the queue and multicast sessions. It backs up SQLite, configuration and the three replaced files under `/var/backups/mist-*`. It tests a database copy and restarts Mist. A failed startup check triggers a rollback of the binaries. Image storage stays in place. Custom builds require a separate migration.

Reload with Ctrl+F5. Under **Mist Configuration → PXE menu** (directly **PXE menu** in `lab-a4936e4`), enable **Show Deploy image** and save a separate **PXE password** (10–72 printable US keyboard characters, no spaces). If you previously used a PIN, replace it now. The previous PIN continues working until you change it. Clearing access disables manual imaging. Assign images from the console, not during public registration.

A registered, enabled computer and a captured, enabled image are required for deployment. Select **Deploy image**, enter the staff password and press Ctrl+X. Select the image and confirm the overwrite. Capture and multicast use the same password. The server issues a single-use ticket for the current host, IP and action, valid for 90 seconds. Tasks already authorized by an administrator or schedule retain unattended boot.

**Network safety.** Default HTTP, DHCP and TFTP do not authenticate the boot chain or protect the password in transit. Isolate the PXE network from students, limit access to the console and never reuse account passwords. The password prompt controls manual operations within Mist. It cannot prevent booting other media or impersonation on a hostile network.

### PXE client update

The release includes the updated PXE client. Reboot workstations via PXE to load it.

Partclone shows throughput, elapsed time and estimated time remaining for [capture](screens/partclone-capture.png) and [restore](screens/partclone-deploy.png). This rate measures partition data before accounting for compression and buffering. Small consoles use text progress.

During capture, `Zstd 3 x5` means compression level 3 with five workers. The client also shows the negotiated NIC speed in Mb/s when the driver reports it. At levels 1–3 the client can use up to eight workers depending on CPU and available RAM. New Partclone images use XXH64 checksums. Existing CRC32 images remain readable. The server verifies files using SHA-256.

Compare Partclone averages on the same partition in the same direction. Multiply MB/s by 0.06 for GB/min. The console reports compressed upload throughput for a capture task. If the link has spare capacity, compare levels 3 and 1 under **Disk images → ZSTD Compression**. Level 1 can increase the image size and slow transfers on a saturated link.

Capture tolerates transient heartbeat failures for roughly 90 seconds. Server rejection stops the operation immediately. Restore keeps its two-failure limit. After an interrupted capture, clear any stale job in the console and start a new capture.

To verify the replacement scripts against the bundled archive, run `bash client/initramfs/lab-overlay.sh --check` with GNU cpio and zstd. After changing them, run the script with `--build` and update `LAB_CLIENT_SHA256` in `install.sh` using the SHA-256 of the original initramfs followed by the overlay. Preserve the digest of any previously distributed client in the updater.

### Black screen after selecting UEFI registration

Search **Hosts** for the MAC shown in the PXE menu. Registration may complete even when the kernel has no working display console. **Add host** creates a record from a name and a wired MAC without collecting inventory.

On a Debian 13 amd64 server with the standard `lab-a4936e4` client, you can test the Debian kernel with EFI console support. Pause all boots and jobs first. This change affects **all PXE clients**. Run the following as root from an up-to-date clone.

```bash
apt install cpio xz-utils zstd kmod
bash scripts/pxe-uefi.sh
```

The script copies the running kernel from `/boot`, adds selected matching drivers to the Mist initramfs and backs up the original pair in `/var/backups/mist-pxe-uefi`. The server OS, Mist service, DHCP and iPXE configuration stay unchanged. Boot one workstation without queued jobs, choose **Quick host registration**, look for **Registration successful** and check its MAC in the web console. If it stalls, record the last line and stage (kernel download, device detection, DHCP, inventory or registration request). Check disk and NIC detection before imaging.

Run `bash scripts/pxe-uefi.sh --restore` to roll back. The updater on `main` preserves a verified UEFI installation. The PXE kernel copy does not track Debian security updates automatically. After rebooting the server into a newer kernel, restore the original pair and run the procedure again.

### Windows and Ubuntu on x64 UEFI

After upgrading, run **Quick host registration** in PXE on each workstation. Mist reads the EFI directories on internal disks without writing to them. Go to **Computers → Edit Workstation → UEFI boot**, select the default system and save. This applies when the PXE menu defaults to local boot. Queued tasks still take priority.

Automatic mode starts Windows on a dual-boot workstation and Ubuntu when only Ubuntu is detected. Both options are offered when no matching loaders are known. Use the arrow keys and Enter for a one-time choice. The default timeout is five seconds. Previously saved timeouts are preserved.

* **Boot Windows 11** starts `\EFI\Microsoft\Boot\bootmgfw.efi`.
* **Boot Ubuntu Desktop** starts `\EFI\ubuntu\shimx64.efi` and tries `\EFI\ubuntu\grubx64.efi` on failure. The local GRUB configuration controls the next step.

These labels reflect the lab setup. EFI files cannot confirm the exact OS version or edition and may outlive an installation. iPXE searches for the first matching file on disks visible to UEFI. Disconnect unrelated bootable media. Mist leaves firmware boot order and GRUB settings unchanged. A missing loader returns to the menu without a countdown. BIOS continues to use drive `0x80`.

If DHCP already serves `snponly-usb.efi`, replacing just that file also works with the `lab-6bd66fd` server. Run these commands as root from the repository when clients are idle. This affects all machines using this filename. DHCP, the PXE kernel and initramfs stay unchanged.

```bash
git pull --ff-only &&
sha256sum -c client/ipxe/prebuilt/SHA256SUMS &&
install -m 0644 -b -S .prev client/ipxe/prebuilt/snponly-usb.efi /var/lib/mist/tftp/snponly-usb.efi
```

To undo the last replacement, run `mv /var/lib/mist/tftp/snponly-usb.efi.prev /var/lib/mist/tftp/snponly-usb.efi`. If selecting **Windows Boot Manager** directly in the firmware menu also fails, check the Windows EFI partition and boot entry.

### USB keyboard in the UEFI menu

If the countdown continues but the arrow keys do nothing, plug a wired keyboard into a rear USB port before powering on. If the countdown also stops, try text mode first. Temporarily clear **Render 1024x768 PNG Background** in **PXE Menu** and save. This display change affects the whole lab.

**If Mist runs ProxyDHCP on Debian**, you can test one machine without changing router settings. Wait until other TFTP transfers finish. The helper restarts `mist-pxe` at the beginning and end of the test. Use a machine with built-in Ethernet and no queued jobs. The unsigned EFI loader can take over USB controllers.

```bash
sudo bash scripts/pxe-usb-test.sh
```

Enter the wired NIC MAC address. Leave the terminal open, PXE boot the workstation and test the arrow keys. Press Enter on the server to restore the configuration. The optional file `snponly-usb.efi` stays in the TFTP root. The helper requires the standard installer ProxyDHCP rules. If the server loses power during the test, check `/etc/mist/pxe.conf` against the backup path printed by the helper.

For x64 UEFI with external DHCP and TFTP, try the [optional USB keyboard loader](../../client/ipxe/prebuilt/README.md) on a machine with built-in Ethernet and no queued jobs. This unsigned loader can take over USB controllers and disrupt other USB devices. Run these commands in an up-to-date clone on the Mist server. Adjust the destination for a custom TFTP root.

```bash
sha256sum -c client/ipxe/prebuilt/SHA256SUMS &&
sudo install -m 0644 client/ipxe/prebuilt/snponly-usb.efi /var/lib/mist/tftp/snponly-usb.efi
```

Record the original DHCP boot filename. Set the UEFI x64 filename to `snponly-usb.efi` only for the test MAC address. Keep the existing TFTP server address. If DHCP only supports a network-wide change, use an isolated test network. PXE boot and check the arrow keys. To roll back, restore the previous DHCP filename and boot again.

## Mist Configuration in the source build

Open **System → Mist Configuration** to check the server version, service status and network addresses.

- **Mist Settings** groups related controls. Select **Expand all** to review them together.
- **Network and DHCP** shows the configured DHCP mode, interface, TFTP directory and boot file sizes and timestamps. Check external DHCP options in OPNsense. File presence alone cannot confirm a successful client download.
- **Image storage** shows capacity and image definition counts. **Add storage** attaches an existing empty directory. Check the mount first for a separate disk.
- **Recent task errors** filters failures in the recent task list by computer, image, message or task ID.
- In **PXE menu**, choose which entries to show and use the preview arrows to reorder them. Select **Save PXE Menu** and check the result under **Saved iPXE script**.
- Administrators can also manage accounts and check for updates. Read-only users can view the configuration home page, PXE menu and activity log.

Switching sections within configuration keeps unsaved edits to the server and PXE forms. Save each form separately before leaving configuration.

### Classroom settings

- **Registration and inventory** allows all computers, inventory refresh for known computers only, or no PXE registration. MAC matching does not replace the staff password. Quick registration appends the last six MAC digits to a 1–9 character prefix.
- **UEFI boot** sets the preferred system when both loaders are detected. Individual computer overrides take priority.
- **Capture and compression** sets the OS, partition table and Zstandard level for new image definitions. To try level 1 on an existing image, edit that image.
- **Wake-on-LAN** sets the IPv4 broadcast destination on UDP port 9. Directed broadcasts configured for legacy rooms take priority.
- **Multicast settings** includes the group address in 239.0.0.0/8 and bitrate limit. Sessions launched from Computers default to requiring all selected clients. If you choose a smaller minimum, review the receiver count in the session form. Transfers can then start without some clients after the timeout.
- **Sign-in security** sets the duration of new sessions from 1 to 168 hours, with a default of 24.
- **Import and export** transfers 15 saved options. Server URL, interface, PXE menu, accounts, passwords and images are excluded. Back up the database separately. Review the JSON differences, click **Load into form**, verify the broadcast and multicast addresses and click **Save Settings**.

## Daily operations

* The compact x64 UEFI menu offers local boot, **Deploy image** and **Quick host registration**. Enable **Capture image** under **PXE menu**. Restore diagnostics and manual multicast under **PXE menu → Extended menu**. Custom backgrounds override the built-in Mist logo.
* In the computer list, select machines and click **New group**. Name the group and save. Select the group, check any active filters, choose **Deploy to group** or **Multicast**, then review the target names before confirming. Only enabled computers matching the filter are included. A computer can belong to multiple groups. Deleting a group keeps its computers and jobs.
* To add space, mount a disk persistently on the Mist server and check the mount with `findmnt -T /mnt/mist-ssd`. In **Disk images → Add storage**, give the location a unique name and specify a dedicated empty directory under `/mnt`, `/srv` or `/media`. Mist checks hard link support, writes a `.mist-volume` marker and saves the location. Choose it on new images. Existing images stay in place. Directories on the same filesystem share space. Mist does not partition, format or mount disks.

### Task queue in the source build

**Tasks** lists active jobs first, followed by pending work and history. Search by computer, MAC, image or exact task number such as `#7`. Filters cover all open jobs and the 100 latest entries. **Clear Finished** removes completed, failed and cancelled jobs from the entire database, including records outside the current view.

* **Capture** shows compressed upload speed and bytes received for the current file. This counter starts over at each partition. Partclone shows block progress on the client.
* **Unicast deploy** estimates progress and remaining transfer time across all compressed partitions. The client can still be writing after the transfer ends. Wait for the completed status.
* **Multicast** has a separate tab with sender speed, partitions and receiver status. Your browser remembers the MB/s or GB/min preference.

## Build a local installation set

Use a Debian 13 amd64 builder with Docker Engine, Git, Go 1.26.12, Node.js 22 and npm. Allow enough space for kernel sources and object files.

```sh
sudo apt-get update
sudo apt-get install -y build-essential bc bison flex libelf-dev libssl-dev liblzma-dev binutils-dev cpio zstd jq kmod curl git xz-utils isolinux perl shellcheck udpcast
(cd web && npm ci && npm run build)
go mod verify
go test ./internal/... ./cmd/... ./web
go vet ./internal/... ./cmd/... ./web
sh scripts/test-install.sh
./client/build-all.sh
mkdir -p dist/lab
CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o dist/lab/mist-server-linux-amd64 ./cmd/mist
cp client/out/tftp/{snponly.efi,ipxe.efi,undionly.kpxe,vmlinuz-mist,initramfs-mist.cpio.zst} dist/lab/
(cd dist/lab && sha256sum mist-server-linux-amd64 snponly.efi ipxe.efi undionly.kpxe vmlinuz-mist initramfs-mist.cpio.zst >checksums.txt)
```

Run these commands in Bash. If the builder and lab server differ, copy the full `dist/lab` directory and `scripts/install.sh` via a trusted channel. On a clean lab server run

```sh
sh scripts/install.sh --check
sudo env MIST_ASSET_DIR="$PWD/dist/lab" sh scripts/install.sh
```

Choose `external` to keep school DHCP in charge. The installer configures local TFTP, checks IPv4 ownership, defaults to HTTP port 80 and leaves firewall and switching policy to the operator. Review the [Polish deployment and recovery guide](operations-pl.md) before upgrading an existing system. A generic download of the latest published release can install older code.

## Verification and maintenance

In the source build, simultaneous requests for the same unchanged partition share a single SHA256 scan after a server restart. Each manifest is still checked against its own stored checksum when available. Manual verification forces a fresh read. For large images, finish verification before starting a classroom deployment. Existing images and PXE clients need no changes. [Server benchmarks and limitations (Polish)](validation.md#weryfikacja-obrazu-przed-deploy).

* [Baseline review and implementation order](audit.md)
* [Network, Cisco, Proxmox and multicast troubleshooting](multicast-igmp.md)
* [Reproducible lab tests and limitations](validation.md)

CI builds the console and server and checks scripts and OS detection. The release workflow also builds the boot stack, runs QEMU, packages SHA256 sums and creates a draft for version tags. A maintainer must review the results, licenses, matching source archives and physical tests before publication. Local `dev` builds reject automatic upgrades.

## License

Mist remains licensed under the [GNU General Public License v3.0](../../LICENSE). Keep the original copyright notices and the licenses for Go and npm dependencies, Linux, iPXE, Alpine packages, udpcast, Partclone and firmware. Binary redistribution requires checking source and firmware obligations for the exact build.

## Disk selection

The disk selectors are included in `lab-a5dcb3b`. On older versions, finish jobs and PXE boots, then run these commands as root in the main checkout.

```bash
git pull --ff-only
bash install.sh --update
```

The installer downloads the server and PXE client, checks hashes, backs up the files and database, and restarts Mist. It preserves the verified kernel and drivers from `pxe-uefi.sh`. Reload the console.

In **Computers → Edit Workstation → Imaging disks**, choose the capture source and deployment target. They can be the same disk. Verify the model, capacity and serial number. **Deployment overwrites data on the selected target.** Save before queuing a job. Each group or multicast receiver uses its own target.

Automatic selection requires exactly one writable fixed disk. Use Quick host registration in PXE to refresh missing inventory. Explicit selection requires a unique combination of serial number, model and capacity. After replacing a disk, register again and select the replacement. If the selected disk is missing or ambiguous, the client stops. Check Tasks for the failure reason.
