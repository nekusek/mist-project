#!/bin/bash
set -euo pipefail
source /usr/local/bin/disk-helper.sh

trap 'report_progress "failed" 0 0 0 0 "capture aborted"' ERR

DISK="$(select_primary_disk)"
if [ -z "${DISK}" ]; then
    report_progress "failed" 0 0 0 0 "no target disk found"
    exit 1
fi

DISK_SIZE="$(lsblk -bdn -o SIZE "${DISK}" | tr -d ' ')"
LAYOUT="$(blkid -o value -s PTTYPE "${DISK}" 2>/dev/null || echo "gpt")"
[ "${LAYOUT}" = "dos" ] && LAYOUT="mbr"

report_progress "active" 1 0 0 "${DISK_SIZE}"

sfdisk --dump "${DISK}" > /tmp/partition_table.sfdisk
curl -fsS -X PUT \
    -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    --data-binary @/tmp/partition_table.sfdisk \
    "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/partition_table.sfdisk" >/dev/null

dd if="${DISK}" of=/tmp/mbr_backup.bin bs=1M count=1 status=none
curl -fsS -X PUT \
    -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    --data-binary @/tmp/mbr_backup.bin \
    "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/mbr_backup.bin" >/dev/null

PARTS_LIST="$(lsblk -lnpo NAME,TYPE "${DISK}" | awk '$2 == "part" {print $1}')"
TOTAL_PARTS="$(echo "${PARTS_LIST}" | grep -c . || echo 1)"
PARTS_JSON="[]"
IDX=0

while IFS= read -r PDEV; do
    [ -z "${PDEV}" ] && continue
    IDX=$((IDX + 1))
    PNUM="$(echo "${PDEV}" | grep -oE '[0-9]+$')"
    FSTYPE="$(lsblk -dn -o FSTYPE "${PDEV}" 2>/dev/null | tr -d ' ')"
    PSIZE="$(lsblk -bdn -o SIZE "${PDEV}" 2>/dev/null | tr -d ' ')"
    LABEL="$(lsblk -dn -o LABEL "${PDEV}" 2>/dev/null | xargs || true)"

    if [ "${FSTYPE}" = "swap" ] || [ -z "${FSTYPE}" ]; then
        continue
    fi

    PC_BIN="$(partclone_bin_for_fs "${FSTYPE}")"
    OUT_FILE="p${PNUM}.partclone.zst"
    PCT=$((IDX * 90 / TOTAL_PARTS))

    echo "Capturing ${PDEV} (${FSTYPE}) with ${PC_BIN} -> ${OUT_FILE}..."
    report_progress "active" "${PCT}" 0 0 "${DISK_SIZE}"

    ZLVL="${MIST_ZSTD_LEVEL:-3}"
    if [ "${PC_BIN}" = "partclone.dd" ]; then
        RESP="$(partclone.dd -s "${PDEV}" -o - -q 2>/dev/null | zstd -T0 -"${ZLVL}" -q | curl -fsS -X PUT -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" --data-binary @- "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/${OUT_FILE}")"
    else
        RESP="$(${PC_BIN} -c -s "${PDEV}" -q 2>/dev/null | zstd -T0 -"${ZLVL}" -q | curl -fsS -X PUT -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" --data-binary @- "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/${OUT_FILE}")"
    fi
    COMP_BYTES="$(echo "${RESP}" | jq -r '.bytes // 0')"

    RESIZABLE=false
    case "${FSTYPE,,}" in
        ntfs|ext2|ext3|ext4|xfs|btrfs) RESIZABLE=true ;;
    esac

    PARTS_JSON="$(echo "${PARTS_JSON}" | jq \
        --argjson num "${PNUM}" \
        --arg dev "${PDEV}" \
        --arg fn "${OUT_FILE}" \
        --arg fs "${FSTYPE}" \
        --argjson sz "${PSIZE:-0}" \
        --argjson csz "${COMP_BYTES:-0}" \
        --arg lbl "${LABEL}" \
        --argjson rsz "${RESIZABLE}" \
        '. + [{number:$num,device:$dev,file_name:$fn,filesystem:$fs,size_bytes:$sz,compressed_bytes:$csz,label:$lbl,resizable:$rsz}]')"
done <<< "${PARTS_LIST}"

MANIFEST="$(jq -n \
    --arg layout "${LAYOUT}" \
    --arg disk "${DISK}" \
    --argjson dsize "${DISK_SIZE:-0}" \
    --argjson parts "${PARTS_JSON}" \
    '{schema_version:1,disk_layout:$layout,source_disk:$disk,disk_size_bytes:$dsize,compression:"zstd",partitions:$parts}')"

curl -fsS -X POST \
    -H "Content-Type: application/json" \
    -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    -d "${MANIFEST}" \
    "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/manifest" >/dev/null

report_progress "completed" 100 0 "${DISK_SIZE}" "${DISK_SIZE}"
echo "Capture completed."
