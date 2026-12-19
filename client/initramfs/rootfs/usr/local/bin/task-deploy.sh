#!/bin/bash
set -Eeuo pipefail
source /usr/local/bin/disk-helper.sh
trap 'report_progress failed 0 0 0 0 "Deploy failed at line $LINENO" || true' ERR
disk=$(select_primary_disk)
base="$MIST_SERVER/api/v1/stream"
auth="X-Mist-Task-Token: $MIST_TASK_TOKEN"
get() {
    curl -fsS --connect-timeout 10 --speed-limit 1 --speed-time 90 -H "$auth" "$base/$1"
}
get "manifest/$MIST_IMAGE_SLUG" > /run/manifest.json
manifest=/run/manifest.json
table=/run/table
get "deploy/$MIST_IMAGE_SLUG/partition_table.sfdisk" > "$table"
layout=$(jq -er .disk_layout "$manifest")
source_size=$(jq -er .disk_size_bytes "$manifest")
size=$(blockdev --getsize64 "$disk")
sector=$(blockdev --getss "$disk")
total=$(jq -er '[.partitions[].compressed_bytes]|add' "$manifest")
count=$(jq -er '.partitions|length' "$manifest")
check_geometry "$size" "$sector" "$source_size" "$table" "$layout"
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
done
[[ $(grep -c '^/dev/' "$table") == "$count" ]]
sfdisk --no-act --wipe never "$disk" < "$table"
if [[ $layout == mbr ]]; then
    get "deploy/$MIST_IMAGE_SLUG/mbr_backup.bin" > /run/mbr
    [[ $(stat -c %s /run/mbr) == 1048576 ]]
fi
report_progress active 0 0 0 "$total"
wait_partition 1
heartbeat 0 >/dev/null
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
done_bytes=0
for ((i=0;i<count;i++)); do
    num=$(jq -er ".partitions[$i].number" "$manifest")
    file=$(jq -er ".partitions[$i].file_name" "$manifest")
    fs=$(jq -er ".partitions[$i].filesystem" "$manifest")
    compressed=$(jq -er ".partitions[$i].compressed_bytes" "$manifest")
    target=$(part_dev "$disk" "$num")
    [[ -b $target && $(blockdev --getsize64 "$target") == "$(jq -er ".partitions[$i].size_bytes" "$manifest")" ]]
    restore=("$(partclone_bin_for_fs "$fs")" -r -s - -o "$target" -q)
    if [[ ${restore[0]} == dd ]]; then restore=(dd of="$target" bs=1M conv=fsync status=none); fi
    if ((i>0)); then wait_partition "$((i+1))"; fi
    report_progress active "$((done_bytes*100/total))" 0 "$done_bytes" "$total"
    echo "Restoring $file to $target ($fs)"
    if [[ $MIST_TASK_TYPE == multicast_deploy ]]; then
        udp-receiver --nokbd --mcast-rdv-address "$MIST_MCAST_ADDR" --portbase "$MIST_MCAST_PORT" \
          --ttl "$MIST_MCAST_TTL" --start-timeout "$MIST_MCAST_WAIT" --receive-timeout 90 \
          --interface "$MIST_ACTIVE_NIC" | zstd -dc | "${restore[@]}"
    else
        get "deploy/$MIST_IMAGE_SLUG/$file" | zstd -dc | "${restore[@]}"
    fi
    done_bytes=$((done_bytes+compressed))
done
sync
if [[ $MIST_RESIZABLE == true ]] && ((size > source_size)); then
    resize_last_partition "$disk" "$layout" "$manifest"
fi
report_progress completed 100 0 "$total" "$total"
