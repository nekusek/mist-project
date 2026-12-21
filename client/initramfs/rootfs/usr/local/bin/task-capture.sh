#!/bin/bash
set -Eeuo pipefail
source /usr/local/bin/disk-helper.sh

DISK=$(select_task_disk) || exit 1
echo "Capture source: $DISK"
phase="reading the partition table on $DISK"
trap 'report_progress failed 0 0 0 0 "Capture failed during $phase (line $LINENO)" || true' ERR

DISK_SIZE="$(lsblk -bdn -o SIZE "${DISK}" | tr -d ' ')"
LAYOUT="$(lsblk -dnro PTTYPE "$DISK")"
[[ $LAYOUT == gpt || $LAYOUT == dos ]]
[ "${LAYOUT}" = "dos" ] && LAYOUT="mbr"

report_progress "active" 1 0 0 "${DISK_SIZE}"

phase="uploading disk metadata"
sfdisk --dump "${DISK}" > /tmp/partition_table.sfdisk
curl -fsS -X PUT \
    -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    --upload-file /tmp/partition_table.sfdisk \
    "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/partition_table.sfdisk" >/dev/null

dd if="${DISK}" of=/tmp/mbr_backup.bin bs=1M count=1 status=none
curl -fsS -X PUT \
    -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    --upload-file /tmp/mbr_backup.bin \
    "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/mbr_backup.bin" >/dev/null

phase="selecting partitions"
PARTS_LIST="$(lsblk -lnpo NAME,TYPE "${DISK}" | awk '$2 == "part" {print $1}')"
if ((MIST_PARTITION)); then
    selected=$(part_dev "$DISK" "$MIST_PARTITION")
    grep -Fxq "$selected" <<< "$PARTS_LIST"
    PARTS_LIST=$selected
fi
TOTAL_PARTS="$(echo "${PARTS_LIST}" | grep -c . || echo 1)"
PARTS_JSON="[]"
IDX=0
ZLVL=${MIST_ZSTD_LEVEL:-3}
[[ $ZLVL =~ ^([1-9]|1[0-9])$ ]]
THREADS=$(capture_threads "$(nproc)" "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" "$ZLVL")
details="Zstd $ZLVL x$THREADS"
if [[ ${MIST_LINK_SPEED:-0} =~ ^[1-9][0-9]*$ ]]; then
    details+=" | ${MIST_LINK_SPEED}Mb/s"
fi

while IFS= read -r PDEV; do
    [ -z "${PDEV}" ] && continue
    IDX=$((IDX + 1))
    PNUM="$(echo "${PDEV}" | grep -oE '[0-9]+$')"
    FSTYPE="$(lsblk -dn -o FSTYPE "${PDEV}" 2>/dev/null | tr -d ' ')"
    PSIZE="$(lsblk -bdn -o SIZE "${PDEV}" 2>/dev/null | tr -d ' ')"
    LABEL="$(lsblk -dn -o LABEL "$PDEV")"

    FSTYPE=${FSTYPE:-raw}
    if ((MIST_PARTITION)); then [[ $FSTYPE != raw && $FSTYPE != swap ]]; fi
    phase="reading $PDEV ($FSTYPE)"
    PC_BIN="$(partclone_bin_for_fs "${FSTYPE}")"
    OUT_FILE="p${PNUM}.partclone.zst"
    PCT=$((IDX * 90 / TOTAL_PARTS))

    echo "Capturing ${PDEV} (${FSTYPE}) with ${PC_BIN} -> ${OUT_FILE}..."
    report_progress "active" "${PCT}" 0 0 "${DISK_SIZE}"

    # Partclone 0.3.40 records XXH64 in each image. Restore auto-detects
    # both the old CRC32 images and new ones. Server SHA-256 stays enabled.
    partclone_ui Capture "$PNUM" "$FSTYPE" "$details"
    clone=("$PC_BIN" -c -s "$PDEV" -o - -a2 "${PC_UI[@]}")
    if [[ $PC_BIN == dd ]]; then clone=(dd if="$PDEV" bs=1M status=progress); fi
    phase="$PC_BIN, compression or upload of $PDEV ($FSTYPE)"
    RESP=$("${clone[@]}" | zstd -T"$THREADS" -"$ZLVL" -q -c | curl -fsS --connect-timeout 10 --speed-time 90 --speed-limit 1 -H "X-Mist-Task-Token: $MIST_TASK_TOKEN" --upload-file - "$MIST_SERVER/api/v1/stream/capture/$MIST_IMAGE_SLUG/$OUT_FILE")
    COMP_BYTES="$(echo "${RESP}" | jq -r '.bytes // 0')"

    RESIZABLE=false
    case "${FSTYPE,,}" in
        ext2|ext3|ext4|ntfs) RESIZABLE=true ;;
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

phase="publishing the image manifest"
MANIFEST="$(jq -n \
    --arg layout "${LAYOUT}" \
    --arg disk "${DISK}" \
    --argjson sector "$(blockdev --getss "$DISK")" \
    --argjson dsize "${DISK_SIZE:-0}" \
    --argjson parts "${PARTS_JSON}" --argjson selected "$MIST_PARTITION" \
    '{schema_version:1,partition_number:$selected,sector_size:$sector,disk_layout:$layout,source_disk:$disk,disk_size_bytes:$dsize,compression:"zstd",partitions:$parts}')"

curl -fsS -X POST \
    -H "Content-Type: application/json" \
    -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    -d "${MANIFEST}" \
    "${MIST_SERVER}/api/v1/stream/capture/${MIST_IMAGE_SLUG}/manifest" >/dev/null

report_progress "completed" 100 0 "${DISK_SIZE}" "${DISK_SIZE}"
echo "Capture completed."
