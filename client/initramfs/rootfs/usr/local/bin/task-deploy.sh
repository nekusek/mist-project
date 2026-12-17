#!/bin/bash
set -euo pipefail
source /usr/local/bin/disk-helper.sh

trap 'report_progress "failed" 0 0 0 0 "deploy aborted"' ERR

DISK="$(select_primary_disk)"
if [ -z "${DISK}" ]; then
    report_progress "failed" 0 0 0 0 "no target disk found"
    exit 1
fi

curl -fsS -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    "${MIST_SERVER}/api/v1/stream/manifest/${MIST_IMAGE_SLUG}" -o /tmp/manifest.json

LAYOUT="$(jq -r '.disk_layout // "gpt"' /tmp/manifest.json)"
TOTAL_BYTES="$(jq -r '[.partitions[].compressed_bytes] | add // 0' /tmp/manifest.json)"
PART_COUNT="$(jq -r '.partitions | length' /tmp/manifest.json)"

report_progress "active" 2 0 0 "${TOTAL_BYTES}"

curl -fsS -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
    "${MIST_SERVER}/api/v1/stream/deploy/${MIST_IMAGE_SLUG}/partition_table.sfdisk" -o /tmp/partition_table.sfdisk

wipefs -a "${DISK}" >/dev/null 2>&1 || true
if [ "${LAYOUT}" = "mbr" ]; then
    if curl -fsS -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
        "${MIST_SERVER}/api/v1/stream/deploy/${MIST_IMAGE_SLUG}/mbr_backup.bin" -o /tmp/mbr_backup.bin 2>/dev/null; then
        dd if=/tmp/mbr_backup.bin of="${DISK}" bs=446 count=1 conv=notrunc status=none || true
    fi
fi

sfdisk --force "${DISK}" < /tmp/partition_table.sfdisk
[ "${LAYOUT}" = "gpt" ] && sgdisk -e "${DISK}" >/dev/null 2>&1 || true
partprobe "${DISK}" 2>/dev/null || true
udevadm settle --timeout=5 || true

DONE_BYTES=0
for i in $(seq 0 $((PART_COUNT - 1))); do
    PNUM="$(jq -r ".partitions[${i}].number" /tmp/manifest.json)"
    FNAME="$(jq -r ".partitions[${i}].file_name" /tmp/manifest.json)"
    FS="$(jq -r ".partitions[${i}].filesystem" /tmp/manifest.json)"
    CBYTES="$(jq -r ".partitions[${i}].compressed_bytes // 0" /tmp/manifest.json)"

    TARGET_PART="$(part_dev "${DISK}" "${PNUM}")"
    PC_BIN="$(partclone_bin_for_fs "${FS}")"
    PCT=$(( (i * 90 / PART_COUNT) + 5 ))

    echo "Deploying ${FNAME} (${FS}) -> ${TARGET_PART}..."
    report_progress "active" "${PCT}" 0 "${DONE_BYTES}" "${TOTAL_BYTES}"

    RESTORE_CMD="${PC_BIN} -r -o ${TARGET_PART} -q"
    if [ "${PC_BIN}" = "partclone.dd" ]; then
        RESTORE_CMD="partclone.dd -s - -o ${TARGET_PART} -q"
    fi

    if [ "${MIST_TASK_TYPE}" = "multicast_deploy" ]; then
        udp-receiver --nokbd \
            --mcast-rdv-addr "${MIST_MCAST_ADDR}" \
            --portbase "${MIST_MCAST_PORT}" \
            --interface "${MIST_ACTIVE_NIC}" | \
            zstd -dc | ${RESTORE_CMD}
    else
        curl -fsSL -H "X-Mist-Task-Token: ${MIST_TASK_TOKEN}" \
            "${MIST_SERVER}/api/v1/stream/deploy/${MIST_IMAGE_SLUG}/${FNAME}" | \
            zstd -dc | ${RESTORE_CMD}
    fi

    DONE_BYTES=$((DONE_BYTES + CBYTES))
done

if [ "${MIST_RESIZABLE}" = "true" ]; then
    resize_last_partition "${DISK}" "${LAYOUT}"
fi

report_progress "completed" 100 0 "${TOTAL_BYTES}" "${TOTAL_BYTES}"
echo "Deploy completed."
