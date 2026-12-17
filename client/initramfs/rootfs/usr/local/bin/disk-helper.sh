#!/bin/bash

select_primary_disk() {
    local dev tran rm_flag
    for dev in /dev/nvme[0-9]n[0-9] /dev/sd[a-z] /dev/vd[a-z]; do
        [ -b "${dev}" ] || continue
        rm_flag="$(lsblk -dn -o RM "${dev}" 2>/dev/null | tr -d ' ')"
        tran="$(lsblk -dn -o TRAN "${dev}" 2>/dev/null | tr -d ' ')"
        [ "${rm_flag}" = "1" ] && continue
        [ "${tran}" = "usb" ] && continue
        echo "${dev}"
        return 0
    done
    return 1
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
        *) echo "partclone.dd" ;;
    esac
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

    curl -fsS -X POST \
        -H "Content-Type: application/json" \
        -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
        -d "${payload}" \
        "${MIST_SERVER}/api/v1/agent/tasks/${MIST_TASK_ID}/progress" >/dev/null 2>&1 || true
}

resize_last_partition() {
    local disk="$1"
    local layout="$2"

    if [ "${layout}" = "gpt" ]; then
        sgdisk -e "${disk}" >/dev/null 2>&1 || true
    fi

    local last_line last_part last_num last_fs
    last_line="$(lsblk -lnpo NAME,FSTYPE "${disk}" | awk '$1 != "'"${disk}"'" && $2 ~ /^(ntfs|ext4|ext3|ext2|xfs|btrfs)$/ {line=$0} END {print line}')"
    [ -z "${last_line}" ] && return 0

    last_part="$(echo "${last_line}" | awk '{print $1}')"
    last_fs="$(echo "${last_line}" | awk '{print $2}')"
    last_num="$(echo "${last_part}" | grep -oE '[0-9]+$')"
    [ -z "${last_num}" ] && return 0

    echo "Expanding partition ${last_part} (${last_fs}) to fill ${disk}..."
    parted -s "${disk}" resizepart "${last_num}" 100% || return 0
    partprobe "${disk}" 2>/dev/null || true
    udevadm settle --timeout=5 || true

    case "${last_fs}" in
        ntfs)
            yes | ntfsresize -f "${last_part}" >/dev/null 2>&1 || true
            ;;
        ext2|ext3|ext4)
            e2fsck -fy "${last_part}" >/dev/null 2>&1 || true
            resize2fs "${last_part}" >/dev/null 2>&1 || true
            ;;
        xfs)
            local mnt="/tmp/xfs_grow"
            mkdir -p "${mnt}"
            if mount "${last_part}" "${mnt}" 2>/dev/null; then
                xfs_growfs "${mnt}" || true
                umount "${mnt}"
            fi
            ;;
        btrfs)
            local mnt="/tmp/btrfs_grow"
            mkdir -p "${mnt}"
            if mount "${last_part}" "${mnt}" 2>/dev/null; then
                btrfs filesystem resize max "${mnt}" || true
                umount "${mnt}"
            fi
            ;;
    esac
}
