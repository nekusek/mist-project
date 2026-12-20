#!/bin/bash
set -eo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
mount -t proc proc /proc
mount -t sysfs sys /sys
mount -t devtmpfs dev /dev
exec </dev/console >/dev/console 2>&1
mount -t tmpfs tmp /tmp
mount -t tmpfs run /run
modprobe e1000
ip link set lo up
ip link set eth0 up
ip addr add 192.0.2.1/24 dev eth0
ip route add 224.0.0.0/4 dev eth0
cd /lab
cat > dhcp.conf <<CONFIG
start 192.0.2.10
end 192.0.2.22
interface eth0
siaddr 192.0.2.1
boot_file http://192.0.2.1/boot/undionly.kpxe
option subnet 255.255.255.0
option router 192.0.2.1
lease_file /tmp/leases
CONFIG
touch /tmp/leases
udhcpd -fS dhcp.conf &
echo '69 dgram udp wait root /usr/sbin/tftpd tftpd -l /lab/tftp' > inetd.conf
inetd -fe /lab/inetd.conf &
./mist -config conf.json serve &
api=http://127.0.0.1:80/api/v1
curl -fsS --retry 8 --retry-connrefused "$api/health" >/dev/null
call(){ curl -fsS -b cookies -H "Content-Type: application/json" "$@"; }
call -d '{"name":"second","primary_mac":"52:54:00:11:44:57","enabled":true}' "$api/hosts" |jq .id
call -d '{"name":"Dual QEMU","image_id":1,"host_ids":[1,2],"interface":"eth0","min_receivers":2,"max_wait_sec":360}' "$api/multicast"|jq .status
for _ in $(seq 1 120);do
 sleep 4
 state=$(call "$api/multicast"|jq -r '.[0].status')
 echo "$state"
 if [[ -e /lab/cancel && $state == waiting ]] && call "$api/tasks" |jq -e 'any(.[]; .status=="active" and .ready_partition==1)' >/dev/null;then
  call -X POST "$api/multicast/1/cancel"
  sleep 8
  if call "$api/tasks" |jq -e '[.[]|select(.status=="cancelled")]|length==2';then echo CANCEL_OK;fi
  poweroff -f
 fi
 call "$api/tasks" |jq -Mc '[.[]|[.id,.status,.ready_partition,.error_message]]'
 if [[ $state == completed || $state == failed ]];then
  call "$api/multicast"|jq '.[0]'
  if [[ $state == completed ]] && call "$api/tasks" |jq -e '[.[]|select(.type=="multicast_deploy" and .status=="completed")]|length==2';then echo TRANSMISSION_OK; fi
  sleep 3
  poweroff -f
 fi
done
poweroff -f
