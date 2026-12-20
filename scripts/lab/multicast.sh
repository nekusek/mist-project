#!/bin/bash
set -euo pipefail
umask 077
here=$(dirname "$(realpath "$0")")
cd "$1"
[[ -s lab.db && -s source.img && -f cookies ]]
work=$(mktemp -d)
mkdir -p "$work/mcroot/lab"
cp -a images tftp lab.db cookies mist "$work/mcroot/lab/"
jq '.listen_addr=":80" | .public_url="http://192.0.2.1" | .data_dir="/lab" | .db_path="/lab/lab.db"' conf.json > "$work/mcroot/lab/conf.json"
install -m 755 "$here/server-init.sh" "$work/mcroot/mcinit"
cd "$work"
echo "Multicast lab in $work"
clients=2
if [[ ${2:-} == cancel ]];then touch mcroot/lab/cancel;clients=1;fi
(cd mcroot;find . -print0 |cpio --null -o --format=newc --owner=+0:+0 |zstd -3 -T2 -o ../mc-extra.zst)
ln -s mcroot/lab/tftp tftp
cat tftp/initramfs-mist.cpio.zst mc-extra.zst > mc-boot.zst
qemu=(qemu-system-x86_64 -accel tcg -m 640 -cpu max -display none -no-reboot)
: >mc-server.log
timeout 500 "${qemu[@]}" -serial file:mc-server.log -monitor none -kernel tftp/vmlinuz-mist -initrd mc-boot.zst -append 'console=ttyS0 quiet rdinit=/mcinit panic=3' -netdev hubport,id=n0,hubid=0 -device e1000,netdev=n0,mac=52:54:00:11:44:01 -netdev socket,id=s1,listen=127.0.0.1:19711 -netdev hubport,id=h1,hubid=0,netdev=s1 -netdev socket,id=s2,listen=127.0.0.1:19712 -netdev hubport,id=h2,hubid=0,netdev=s2 &
server=$!
pids=("$server")
trap 'kill "${pids[@]}" 2>/dev/null || true' EXIT
for _ in $(seq 1 100);do grep -q "^waiting" mc-server.log && break; kill -0 "$server"; sleep 1;done
grep -q "^waiting" mc-server.log
for ((i=1;i<=clients;i++));do
    sleep 3
    mac=52:54:00:11:44:$((53+i*2))
    truncate -s 72M "mc-$i.img"
    timeout 460 "${qemu[@]}" -monitor none -boot n -drive file="mc-$i.img",if=virtio,format=raw \
        -netdev socket,id=n1,connect=127.0.0.1:1971$i -device e1000,netdev=n1,mac="$mac" &
    pids+=("$!")
done
wait "$server"
if [[ $clients == 1 ]];then
    grep -q CANCEL_OK mc-server.log
    cmp -n 75497472 mc-1.img /dev/zero
    echo "Session cancelled, target untouched"
else
    grep -q TRANSMISSION_OK mc-server.log
    for i in 1 2;do
        dd if="mc-$i.img" of=ext4.bin bs=1M skip=1 count=48 status=none
        debugfs -R 'cat /check.txt' ext4.bin | grep -Fx verify-mist-ext4
        e2fsck -fn ext4.bin
        dd if="mc-$i.img" of=second.bin bs=1M skip=49 status=none
        e2fsck -fn second.bin
        test "$(sfdisk -J "mc-$i.img" | jq '.partitiontable.partitions[1].size')" -gt 20480
    done
    echo "Two multicast targets verified"
fi
