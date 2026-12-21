#!/usr/bin/env bash
# Simulate a live worker and timed HTTP responses without touching any disks.
set -euo pipefail
cd "$(dirname "$0")/.."
source client/initramfs/rootfs/usr/local/bin/disk-helper.sh
# Exercise the read-only FAT listing format used by the Alpine client.
(
    timeout() {
        [[ $* == '6 fsck.fat -n -l /dev/test' ]] || return 2
        cat <<'LIST'
Checking file /EFI/Microsoft (MICROS~1)
Checking file /EFI/Microsoft/Boot/BOOTMGFW.EFI
Checking file /EFI/ubuntu/shimx64.efi (SHIMX64.EFI)
Checking file /EFI/UBUNTU/GRUBX64.EFI
Checking file /EFI/backup/ubuntu/shimx64.efi
Checking file /EFI/Microsoft/Boot/bootmgfw.efi.old
LIST
    }
    [[ $(efi_loaders /dev/test) == $'windows\nshim\ngrub' ]]
    timeout() { return 124; }
    if efi_loaders /dev/test; then exit 1; fi
)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if command -v cpio >/dev/null && command -v zstd >/dev/null; then
    bash client/initramfs/lab-overlay.sh --check
fi

partclone_ui Capture 2 ntfs 2>"$tmp/stderr"
# The server test uses the same simulated NVMe serial, model and capacity.
(
    inventory=$'/dev/sda\n/dev/nvme0n1'
    mounted=
    fixed_disks() { printf '%s\n' "$inventory"; }
    lsblk() {
        case "$*" in
            *MOUNTPOINT*) echo "$mounted" ;;
            *nvme*) echo '{"blockdevices":[{"serial":"MISTTEST   ","model":"QEMU NVMe Ctrl   ","size":536870912}]}' ;;
            *) echo '{"blockdevices":[{"serial":"data","model":"WDC","size":1000204886016}]}' ;;
        esac
    }
    wanted=5d5820a6f9db8a44272690c6c13f90e553aac604589887a687c0b908d5d7d399
    [[ $(select_primary_disk "$wanted") == /dev/nvme0n1 ]]
    if select_primary_disk 2>/dev/null; then exit 1; fi
    inventory=/dev/sda
    if select_primary_disk "$wanted" 2>/dev/null; then exit 1; fi
    [[ $(select_primary_disk) == /dev/sda ]]
    inventory=$'/dev/nvme0n1\n/dev/nvme1n1'
    if select_primary_disk "$wanted" 2>/dev/null; then exit 1; fi
    inventory=/dev/nvme1n1
    [[ $(select_primary_disk "$wanted") == /dev/nvme1n1 ]]
    mounted=/mnt
    if select_primary_disk "$wanted" 2>/dev/null; then exit 1; fi
)
[[ ${PC_UI[*]} == '--prog-second -f 1' ]]
[[ $(capture_threads 1 524288 1) == 1 ]]
[[ $(capture_threads 3 4194304 1) == 2 ]]
[[ $(capture_threads 6 4194304 3) == 5 ]]
[[ $(capture_threads 16 8388608 1) == 8 ]]
[[ $(capture_threads 8 524288 3) == 2 ]]
[[ $(capture_threads 8 8388608 19) == 2 ]]

# The fake clock advances by 30 seconds per attempt. A good heartbeat must
# reset the capture grace period. A stopped worker needs no further requests.
sleep() { SECONDS=$((SECONDS+30)); attempt=$((attempt+1)); }
kill() {
    case "$*" in
        '-0 123') [[ $attempt -le ${#responses[@]} ]] ;;
        '-TERM -- -123') stopped=1 ;;
        *) return 1 ;;
    esac
}
heartbeat() {
    echo "${responses[attempt-1]}"
    case "${responses[attempt-1]}" in
        200) return 0 ;;
        000) return 28 ;;
        *) return 22 ;;
    esac
}
check_monitor() {
    local MIST_TASK_TYPE=$1 expected=$2 attempt=0 stopped=0
    shift 2
    local responses=("$@")
    monitor_task 123 >"$tmp/reason"
    [[ $stopped == "$expected" ]]
    if ((stopped)); then
        ((attempt == ${#responses[@]}))
        [[ -s $tmp/reason ]]
    else
        [[ ! -s $tmp/reason ]]
    fi
}
check_monitor capture 0 000 000 200 503 000 200
check_monitor capture 1 000 000 000
grep -q 'unavailable' "$tmp/reason"
check_monitor capture 1 403
grep -q 'rejected (HTTP 403)' "$tmp/reason"
check_monitor capture 1 000 409
check_monitor deploy 1 000 000
check_monitor multicast_deploy 1 503 000
echo 'PXE client checks passed'
