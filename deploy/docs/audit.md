# Mist lab deployment review

Baseline `9cbc5e5`, main, 16 commits. The first six introduced the Go service, Alpine client, React UI, installer and release workflows. The next seven addressed build permissions, EFI linking, firmware size, download stalls, piped input and HTTP port selection. The last three added management pages, PXE customization and the embedded build directory.

## Existing paths

* One Go process serves the embedded React 19/Vite/Tailwind 4 app, chi HTTP API, websocket events and task streams. SQLite uses WAL, foreign keys and a single connection. Two SQL migrations cover users, settings, hosts and NICs, rooms, images, tasks, multicast sessions, audit, schedules and snapin assignments.
* The scheduler queues one-time or basic five-field schedules. Room and host actions include WoL, CSV, batch moves and image assignment. iPXE chains to HTTP. Alpine uses udev, udhcpc, partclone, zstd, sfdisk and udpcast. The on-disk format is Mist JSON plus partition streams and disk metadata. There is no existing FOG/NFS transport.
* Admin authentication uses bcrypt and signed cookies. The installer targets systemd/OpenRC. Releases contain the static web/server executable, three bootloaders, a kernel and initramfs.

## Findings and implementation order

1. Reproduce the build. Go 1.24 in CI is below the minimum for the pinned SQLite and websocket modules. Module checksums are missing. Vite empties the tracked embed directory.
2. Protect the data path. Public boot scripts expose a global bearer and the PIN. Tokens lack direction, image and lifetime checks. A later progress event can revive a cancelled task. Capture uses curl data buffering and replaces files of the previous image before success. Deploy wipes the first fixed disk before checking size. Resize selects the last supported filesystem even when a recovery partition follows it. NIC registration searches only one address and ignores write conflicts.
3. Coordinate multicast. Task insertion errors are discarded. Port wrapping, repeated client counts across partitions, line-oriented parsing of carriage returns, no startup/stall deadline and unchecked client completion make the reported state unreliable. The group option controls rendezvous only. Benchmark in isolation before attributing a speed issue to the switch.
4. Align boot, kernel and installer. Fixed HTTP ports, a single DHCP candidate, unbounded early retries, a missing checksum treated as success, unverified optional tools, and resetting credentials on repeat installation need attention. Validate firmware against the actual kernel. Do not change any campus switch or router.
5. Expose measured metrics and diagnostic context. Dashboard counts truncate after 20 tasks. The history records the fastest stream per second. Review responsiveness, keyboard navigation, empty states and live updates in Chromium.
6. Verify updates, rollback, migrations, client builds and end-to-end operation. AD, hostname changes and snapin execution require an installed OS agent and an enrollment trust model. The existing fields and assignment tables alone cannot run them. The original updater replaces only the server and ignores restart failure.

Findings describe the baseline. Consult the current runbook and test report for implemented scope and deployment limits.
