#!/usr/bin/env bash
# Simulate a live worker and timed HTTP responses without touching any disks.
set -euo pipefail
cd "$(dirname "$0")/.."
source client/initramfs/rootfs/usr/local/bin/disk-helper.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if command -v cpio >/dev/null && command -v zstd >/dev/null; then
    bash client/initramfs/lab-overlay.sh --check
fi

partclone_ui Capture 2 ntfs 2>"$tmp/stderr"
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
