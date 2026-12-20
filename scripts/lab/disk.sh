#!/bin/bash
set -euo pipefail
umask 077
artifacts=$(realpath "$1")
bin=$(realpath "$2")
work=$(mktemp -d)
cd "$work"
echo "Isolated disk test in $work"
cp -r "$artifacts" tftp
cp "$bin" mist
chmod +x mist
port=${LAB_PORT:-18080}
jq -n --arg server "http://10.0.2.2:$port" --arg addr "127.0.0.1:$port" --arg dir "$work" \
    '{data_dir:$dir,public_url:$server,listen_addr:$addr,db_path:($dir+"/lab.db")}' >conf.json
login=$(head -c 18 /dev/urandom | base64)
printf '%s\n' "$login" | ./mist -config conf.json reset-password lab - >/dev/null
./mist -config conf.json serve >server.log 2>&1 &
srv=$!
trap 'kill "$srv" 2>/dev/null || true' EXIT
api=http://127.0.0.1:$port/api/v1
curl -fsS --retry 5 --retry-connrefused "$api/health" >/dev/null
printf '{"username":"lab","password":"%s"}' "$login" | curl -c cookies -fsS -H 'Content-Type: application/json' --data-binary @- "$api/auth/login" >/dev/null
unset login
call(){ curl -fsS -b cookies -H 'Content-Type: application/json' "$@"; }

mac=52:54:00:11:44:55
boot() {
    local mode=$1 disk=$2 args
    args=$(curl -fsS "$api/ipxe/boot?mac=$mac" | awk -v task="$mode" '/^kernel / && $0 ~ ("mist_task_type=" task " ") {sub(/^kernel [^ ]+ /,"");print;exit}')
    [[ -n $args ]]
    args=${args//\$\{boot_mac\}/$mac}
    echo "Booting $mode on $disk"
    { sleep .4; echo 'set_link nic2 off'; } | timeout 180 qemu-system-x86_64 \
        -accel tcg -m 768 -smp 2 -cpu max -display none -monitor stdio -no-reboot \
        -kernel tftp/vmlinuz-mist -initrd tftp/initramfs-mist.cpio.zst -append "$args" \
        -drive file="$disk",if=virtio,format=raw -netdev user,id=n1 \
        -device e1000,netdev=n1,mac=$mac -netdev user,id=n2,net=10.10.0.0/24 \
        -device e1000,id=nic2,netdev=n2,mac=52:54:00:11:44:56 >monitor.log
    if [[ $mode == register ]]; then
        call "$api/hosts" | jq -e 'length==1 and (.[0].nics|length)==2 and any(.[0].nics[];.last_carrier==false)'
    else
        call "$api/tasks" | jq -e --arg state "${3:-completed}" '.[0].status==$state'
    fi
}

truncate -s 64M source.img
printf 'label: gpt\nstart=2048, size=98304, type=L\nstart=100352, size=20480, type=L\n' | sfdisk source.img >/dev/null
mkdir files
echo verify-mist-ext4 > files/check.txt
mkfs.ext4 -q -F -d files -E offset=1048576 source.img 48M
mkfs.ext4 -q -F -E offset=51380224 source.img 10M
boot register source.img
call -d '{"name":"Test","os_type":"linux","resizable":true}' "$api/images" >/dev/null
call -d '{"image_id":1}' "$api/hosts/1/capture" >/dev/null
boot capture source.img
truncate -s 96M dest.img
call -d '{"image_id":1}' "$api/hosts/1/deploy" >/dev/null
boot deploy dest.img
check_file(){
    dd if="$1" of=ext4.bin bs=1M skip=1 count=48 status=none
    debugfs -R 'cat /check.txt' ext4.bin | grep -Fx verify-mist-ext4
    e2fsck -fn ext4.bin
}
check_file dest.img
test "$(sfdisk -J dest.img | jq '.partitiontable.partitions[1].size')" -gt 20480
call -d '{"name":"Partition","os_type":"linux","image_type":"single_partition","partition_number":1}' "$api/images" >/dev/null
call -d '{"image_id":2}' "$api/hosts/1/capture" >/dev/null
boot capture source.img
mkfs.ext4 -q -F -E offset=1048576 dest.img 48M
digest(){
    { head -c 1048576 dest.img; tail -c +51380225 dest.img; } | sha256sum
}
before=$(digest)
call -d '{"image_id":2}' "$api/hosts/1/deploy" >/dev/null
boot deploy dest.img
check_file dest.img
test "$before" = "$(digest)"
truncate -s 32M short.img
before=$(sha256sum short.img)
call -d '{"image_id":1}' "$api/hosts/1/deploy" >/dev/null
boot deploy short.img failed
test "$before" = "$(sha256sum short.img)"
echo "Disk tests passed"
kill "$srv"
wait "$srv"
trap - EXIT
if [[ -n ${LAB_MULTICAST:-} ]]; then
    bash "$LAB_MULTICAST" "$work"
    bash "$LAB_MULTICAST" "$work" cancel
fi
