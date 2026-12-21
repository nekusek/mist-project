#!/bin/bash
set -Eeuo pipefail
source /usr/local/bin/disk-helper.sh
disk=$(select_task_disk) || exit 1
echo "Deployment target: $disk"
phase="loading image metadata"
trap 'report_progress failed 0 0 0 0 "Deploy failed during $phase (line $LINENO)" || true' ERR
base="$MIST_SERVER/api/v1/stream"
auth="X-Mist-Task-Token: $MIST_TASK_TOKEN"
get() {
    curl -fsS --connect-timeout 10 --speed-limit 1 --speed-time 90 -H "$auth" "$base/$1"
}
phase="manifest and checksum verification"
get "manifest/$MIST_IMAGE_SLUG" > /run/manifest.json
manifest=/run/manifest.json
table=/run/table
get "deploy/$MIST_IMAGE_SLUG/partition_table.sfdisk" > "$table"
phase="partition and disk compatibility checks"
layout=$(jq -er .disk_layout "$manifest")
source_size=$(jq -er .disk_size_bytes "$manifest")
size=$(blockdev --getsize64 "$disk")
sector=$(blockdev --getss "$disk")
total=$(jq -er '[.partitions[].compressed_bytes]|add' "$manifest")
count=$(jq -er '.partitions|length' "$manifest")
[[ $(jq -r '.partition_number // 0' "$manifest") == "$MIST_PARTITION" ]]
if ((MIST_PARTITION)); then
    [[ $count == 1 && $(jq -er '.partitions[0].number' "$manifest") == "$MIST_PARTITION" ]]
    [[ $(jq -er .sector_size "$manifest") == "$sector" ]]
    target_layout=$(lsblk -dnro PTTYPE "$disk")
    [[ $target_layout == "$layout" || ( $layout == mbr && $target_layout == dos ) ]]
else
    phase="target capacity, layout or sector size check"
    check_geometry "$size" "$sector" "$source_size" "$table" "$layout"
fi
source_disk=$(jq -er .source_disk "$manifest")
[[ $source_disk =~ ^/dev/(sd[a-z]+|vd[a-z]+|nvme[0-9]+n[0-9]+)$ ]]
sed -i -e '/^device:/d' -e '/^last-lba:/d' "$table"
for ((i=0;i<count;i++)); do
    num=$(jq -er ".partitions[$i].number" "$manifest")
    fs=$(jq -er ".partitions[$i].filesystem" "$manifest")
    command -v "$(partclone_bin_for_fs "$fs")"
    src=$(part_dev "$source_disk" "$num")
    dst=$(part_dev "$disk" "$num")
    sed -i "s|^${src}[[:space:]]*:|$dst :|" "$table"
    sectors=$(awk -v dev="$dst" '$1==dev {sub(/^.*size= */,"");sub(/,.*/,"");print $1}' "$table")
    [[ $sectors =~ ^[0-9]+$ ]]
    ((sectors*sector == $(jq -er ".partitions[$i].size_bytes" "$manifest")))
    if ((MIST_PARTITION)); then
        [[ -b $dst && $fs != raw && $fs != swap ]]
        [[ $(lsblk -dnro FSTYPE "$dst") == "$fs" && $(blockdev --getsize64 "$dst") == "$((sectors*sector))" ]]
        type=$(awk -v dev="$dst" '$1==dev {sub(/^.*type= */,"");sub(/,.*/,"");print tolower($1)}' "$table")
        actual=$(sfdisk --part-type "$disk" "$num")
        [[ -n $type && $type == "${actual,,}" ]]
    fi
done
if ((!MIST_PARTITION)); then
    [[ $(grep -c '^/dev/' "$table") == "$count" ]]
    phase="partition table dry run"
    sfdisk --no-act --wipe never "$disk" < "$table"
    if [[ $layout == mbr ]]; then
        get "deploy/$MIST_IMAGE_SLUG/mbr_backup.bin" > /run/mbr
        [[ $(stat -c %s /run/mbr) == 1048576 ]]
    fi
fi
report_progress active 0 0 0 "$total"
phase="multicast readiness"
wait_partition 1
heartbeat 0 >/dev/null
# A multicast receiver may have waited several minutes since initial discovery.
phase="rechecking target disk before writing"
[[ $(select_task_disk) == "$disk" ]]
if ((!MIST_PARTITION)); then
    phase="writing the partition table"
    sfdisk --wipe always --wipe-partitions always "$disk" < "$table"
    if [[ $layout == mbr ]]; then
        dd if=/run/mbr of="$disk" bs=446 count=1 conv=notrunc status=none
        first=$(sfdisk -J "$disk" | jq -er '[.partitiontable.partitions[].start]|min')
        if ((first*sector>=1048576)); then
            dd if=/run/mbr of="$disk" bs="$sector" skip=1 seek=1 conv=notrunc status=none
        fi
    fi
    partprobe "$disk"
    udevadm settle --timeout=15
fi
done_bytes=0
for ((i=0;i<count;i++)); do
    num=$(jq -er ".partitions[$i].number" "$manifest")
    file=$(jq -er ".partitions[$i].file_name" "$manifest")
    fs=$(jq -er ".partitions[$i].filesystem" "$manifest")
    compressed=$(jq -er ".partitions[$i].compressed_bytes" "$manifest")
    target=$(part_dev "$disk" "$num")
    [[ -b $target && $(blockdev --getsize64 "$target") == "$(jq -er ".partitions[$i].size_bytes" "$manifest")" ]]
    phase="restoring partition $num ($fs)"
    partclone_ui Deploy "$num" "$fs"
    restore=("$(partclone_bin_for_fs "$fs")" -r -s - -o "$target" "${PC_UI[@]}")
    if [[ ${restore[0]} == dd ]]; then restore=(dd of="$target" bs=1M conv=fsync status=progress); fi
    if ((i>0)); then wait_partition "$((i+1))"; fi
    report_progress active "$((done_bytes*100/total))" 0 "$done_bytes" "$total"
    echo "Restoring $file to $target ($fs)"
    if [[ $MIST_TASK_TYPE == multicast_deploy ]]; then
        udp-receiver --nokbd --no-progress --mcast-rdv-address "$MIST_MCAST_ADDR" --portbase "$MIST_MCAST_PORT" \
          --ttl "$MIST_MCAST_TTL" --start-timeout "$MIST_MCAST_WAIT" --receive-timeout 90 \
          --interface "$MIST_ACTIVE_NIC" | zstd -dc | "${restore[@]}"
    else
        get "deploy/$MIST_IMAGE_SLUG/$file" | zstd -dc | "${restore[@]}"
    fi
    done_bytes=$((done_bytes+compressed))
done
sync
if ((!MIST_PARTITION)) && [[ $MIST_RESIZABLE == true ]] && ((size > source_size)); then
    phase="filesystem expansion"
    resize_last_partition "$disk" "$layout" "$manifest"
fi
report_progress completed 100 0 "$total" "$total"
