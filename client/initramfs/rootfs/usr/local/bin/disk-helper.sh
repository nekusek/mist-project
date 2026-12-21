#!/bin/bash

# The server computes the same fingerprint from the registration inventory.
# Device paths can change after a reboot. Require an exact, unique match.
disk_identity() {
    lsblk -bdJ -o SERIAL,MODEL,SIZE "$1" | jq -er '
      .blockdevices[0] | def tidy: (. // "") | gsub("^\\s+|\\s+$";"");
      if (.serial|tidy) == "" or .size <= 0 then error("missing disk identity")
      else (.serial|tidy), (.model|tidy), .size end' | sha256sum | cut -d' ' -f1
}

# Read the ESP directory without mounting the volume or changing it. The
# Debian compatibility kernel may not have the FAT codepage modules.
efi_loaders() {
    local rc=0 found
    found=$(LC_ALL=C timeout 6 fsck.fat -n -l "$1" 2>/dev/null | awk '
        { path=tolower($0); sub(/ \([^)]*\)$/, "", path) }
        path=="checking file /efi/microsoft/boot/bootmgfw.efi" { print "windows" }
        path=="checking file /efi/ubuntu/shimx64.efi" { print "shim" }
        path=="checking file /efi/ubuntu/grubx64.efi" { print "grub" }
    ') || rc=$?
    # A dirty FAT can return 1 even when the directory was readable.
    if ((rc != 0)) && [[ $rc != 1 || -z $found ]]; then return 1; fi
    printf '%s\n' "$found"
}

disk_inventory() {
    local disks dev parttype fs flags result part disk
    disks=$(lsblk -bdJ -o NAME,MODEL,SERIAL,SIZE,TYPE,RM,RO,TRAN |
        jq '[.blockdevices[]|select(.type=="disk")|del(.type)]') || return 1
    while read -r disk; do
        [[ $disk =~ ^(sd[a-z]+|vd[a-z]+|nvme[0-9]+n[0-9]+)$ ]] || continue
        dev=/dev/$disk
        part=$(lsblk -nrpo NAME,PARTTYPE,FSTYPE "$dev" 2>/dev/null) || continue
        result=""
        while read -r dev parttype fs; do
            case ${parttype,,} in
                c12a7328-f81f-11d2-ba4b-00a0c93ec93b|0xef|ef) ;;
                *) continue ;;
            esac
            [[ $fs == vfat && -b $dev ]] || continue
            flags=$(efi_loaders "$dev") || { result=unknown; break; }
            result+=" $flags"
        done <<< "$part"
        [[ $result != unknown ]] || continue
        disks=$(jq --arg disk "$disk" --arg flags "$result" '
            (.[] | select(.name==$disk) | .efi) = {
              windows: ($flags|contains("windows")), shim: ($flags|contains("shim")), grub: ($flags|contains("grub"))
            }' <<< "$disks") || return 1
    done < <(jq -r '.[]|select(.rm!=true and .tran!="usb")|.name' <<< "$disks")
    printf '%s\n' "$disks"
}

fixed_disks() {
    local dev type list attrs
    list=$(lsblk -dnrpo NAME,TYPE) || return 1
    while read -r dev type; do
        [[ $type == disk && $dev =~ ^/dev/(sd[a-z]+|vd[a-z]+|nvme[0-9]+n[0-9]+)$ && -b $dev ]] || continue
        attrs=$(lsblk -dnro RM,RO,TRAN "$dev") || return 1
        [[ $attrs == "0 0" || $attrs == "0 0 "* ]] && [[ $attrs != "0 0 usb" ]] || continue
        echo "$dev"
    done <<< "$list"
}

select_primary_disk() {
    local wanted=${1:-} dev list mounts id
    local -a candidates=()
    list=$(fixed_disks) || { echo "Cannot enumerate disks" >&2; return 1; }
    while read -r dev; do
        [[ -n $dev ]] || continue
        if [[ -n $wanted ]]; then
            id=$(disk_identity "$dev" 2>/dev/null) || continue
            [[ $id == "$wanted" ]] || continue
        fi
        candidates+=("$dev")
    done <<< "$list"
    if ((${#candidates[@]} != 1)); then
        if [[ -n $wanted ]]; then
            echo "Selected disk missing, ineligible or ambiguous. Check the host disk settings." >&2
        elif ((${#candidates[@]} > 1)); then
            echo "Multiple fixed disks. Select a disk in the host settings." >&2
        else
            echo "No writable fixed disk detected." >&2
        fi
        return 1
    fi
    dev=${candidates[0]}
    mounts=$(lsblk -nrpo MOUNTPOINT "$dev") || { echo "Cannot verify disk mounts" >&2; return 1; }
    if [[ $mounts =~ [^[:space:]] ]]; then echo "Disk is mounted" >&2; return 1; fi
    echo "$dev"
}

# Keep the original error in the task and on the console, even under set -E.
select_task_disk() {
    local selected
    if ! selected=$(select_primary_disk "${MIST_DISK_ID:-}" 2>&1); then
        echo "$selected" >&2
        report_progress failed 0 0 0 0 "$selected" || true
        return 1
    fi
    echo "$selected"
}

part_dev() {
    local disk="$1"
    local num="$2"
    case "${disk}" in
        *nvme*|*mmcblk*|*loop*) echo "${disk}p${num}" ;;
        *) echo "${disk}${num}" ;;
    esac
}

partclone_bin_for_fs() {
    local fs="${1,,}"
    case "${fs}" in
        ntfs) echo "partclone.ntfs" ;;
        ext2|ext3|ext4) echo "partclone.${fs}" ;;
        btrfs) echo "partclone.btrfs" ;;
        xfs) echo "partclone.xfs" ;;
        vfat|fat32|fat16|msdos) echo "partclone.fat32" ;;
        exfat) echo "partclone.exfat" ;;
        raw|swap) echo "dd" ;;
        *) echo "Unsupported filesystem: $fs" >&2; return 1 ;;
    esac
}

# Keep a CPU available for Partclone and upload on larger clients. Higher
# Zstd levels have larger workspaces, so retain the previous limit there.
capture_threads() {
    local cpus=$1 available_kib=$2 level=$3 threads=2
    if ((cpus == 1)); then
        threads=1
    elif ((level <= 3 && cpus > 3 && available_kib >= 1048576)); then
        threads=$((cpus-1))
        if ((threads > 8)); then threads=8; fi
    fi
    printf '%d\n' "$threads"
}

# The clone stream uses stdout. Keep the display on stderr, including when
# running inside a pipeline. Small or serial consoles get plain progress.
partclone_ui() {
    local rows cols
    PC_UI=(--prog-second -f 1)
    if [[ -t 2 && -c /dev/stderr && -r /etc/terminfo/l/linux ]] &&
        read -r rows cols < <(stty size <&2) && ((rows >= 24 && cols >= 80)); then
        PC_UI+=(-N -n "Mist | $1 | p$2 $3${4:+ | $4}")
    fi
}

report_progress() {
    local status="$1"
    local pct="$2"
    local speed="$3"
    local transferred="$4"
    local total="$5"
    local err_msg="${6:-}"

    [ -z "${MIST_TASK_ID:-}" ] && return 0
    local payload
    payload="$(jq -n \
        --arg status "${status}" \
        --argjson pct "${pct:-0}" \
        --argjson speed "${speed:-0}" \
        --argjson transferred "${transferred:-0}" \
        --argjson total "${total:-0}" \
        --arg nic "${MIST_ACTIVE_NIC:-}" \
        --arg mac "${MIST_ACTIVE_MAC:-}" \
        --arg err "${err_msg}" \
        '{status:$status,progress_percent:$pct,speed_bps:$speed,bytes_transferred:$transferred,bytes_total:$total,active_nic:$nic,active_mac:$mac,error_message:$err}')"

    curl -fsS --max-time 10 -X POST \
        -H "Content-Type: application/json" \
        -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
        -d "${payload}" \
        "${MIST_SERVER}/api/v1/agent/tasks/${MIST_TASK_ID}/progress" >/dev/null
}

heartbeat() {
    local ready=$1
    shift
    curl -fsS --max-time 8 -X POST -H "X-Mist-Task-Token: $MIST_TASK_TOKEN" "$@" \
      "$MIST_SERVER/api/v1/agent/tasks/$MIST_TASK_ID/heartbeat?ready=$ready&speed=${MIST_LINK_SPEED:-0}"
}

# Capture only reads the disk. Allow transient control traffic delays during
# uploads, but never extend the retry window for a writer or a revoked task.
monitor_task() {
    local worker=$1 last_ok=$SECONDS misses=0 delay=5 status rc reason
    while kill -0 "$worker" 2>/dev/null; do
        sleep "$delay"
        kill -0 "$worker" 2>/dev/null || return 0
        rc=0
        status=$(heartbeat 0 -o /dev/null -w '%{http_code}' 2>/dev/null) || rc=$?
        if [[ $rc == 0 && $status == 200 ]]; then
            last_ok=$SECONDS misses=0 delay=5
            continue
        fi
        case "$status" in
            000|''|200|408|429|5??)
                misses=$((misses+1))
                if [[ $MIST_TASK_TYPE == capture ]]; then
                    delay=3
                    ((SECONDS-last_ok >= 90)) || continue
                else
                    delay=0
                    ((misses >= 2)) || continue
                fi
                reason="Task heartbeat unavailable (HTTP ${status:-000}, curl $rc, $((SECONDS-last_ok))s since last reply)" ;;
            *) reason="Task heartbeat rejected (HTTP $status)" ;;
        esac
        kill -0 "$worker" 2>/dev/null || return 0
        printf '%s\n' "$reason"
        kill -TERM -- "-$worker" 2>/dev/null || true
        return 0
    done
}

wait_partition() {
    [[ $MIST_TASK_TYPE == multicast_deploy ]] || return 0
    local until_sec=$((SECONDS+MIST_MCAST_WAIT+30)) admitted
    while ((SECONDS < until_sec)); do
        admitted=$(heartbeat "$1" | jq -er .partition) || return 1
        [[ $admitted == "$1" ]] && return 0
        sleep 1
    done
    return 1
}

check_geometry() {
    local size=$1 sector=$2 required=$3 table=$4 layout=$5
    ((required>0 && size>=required)) || { echo "Target too small" >&2; return 1; }
    [[ $layout == gpt || $layout == mbr ]] || return 1
    [[ $layout == gpt ]] && grep -qx 'label: gpt' "$table" || { [[ $layout == mbr ]] && grep -qx 'label: dos' "$table"; } || return 1
    grep -qx "sector-size: $sector" "$table" || { echo "Logical sector size mismatch" >&2; return 1; }
}

resize_last_partition() {
    local disk=$1 layout=$2 manifest=$3 last num fs
    [[ $layout == gpt ]] || return 0
    last=$(sfdisk -J "$disk" | jq -er '.partitiontable.partitions|max_by(.start+.size)|.node')
    num=$(grep -oE '[0-9]+$' <<< "$last")
    fs=$(jq -r --argjson n "$num" '.partitions[]|select(.number==$n and .resizable)|.filesystem' "$manifest")
    case "$fs" in
        ext2|ext3|ext4) e2fsck -fn "$last" || return 1 ;;
        ntfs) ntfsresize --no-action "$last" || return 1 ;;
        *) return 0 ;;
    esac
    parted -s "$disk" resizepart "$num" 100%
    partprobe "$disk"
    udevadm settle --timeout=10
    case "$fs" in
        ext*) resize2fs "$last" ;;
        ntfs) ntfsresize --no-action "$last" && ntfsresize --no-progress-bar "$last" </dev/null ;;
    esac
}
