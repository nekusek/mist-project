#!/bin/bash
set -euo pipefail
source /usr/local/bin/disk-helper.sh

ARCH="$(uname -m)"
BOOT_MODE="bios"
[ -d /sys/firmware/efi ] && BOOT_MODE="uefi"

MFG="$(dmidecode -s system-manufacturer 2>/dev/null | head -n1 | xargs || true)"
PRODUCT="$(dmidecode -s system-product-name 2>/dev/null | head -n1 | xargs || true)"
SERIAL="$(dmidecode -s system-serial-number 2>/dev/null | head -n1 | xargs || true)"
CPU_MODEL="$(awk -F: '/model name/{print $2; exit}' /proc/cpuinfo | xargs || true)"
RAM_KB="$(awk '/MemTotal/{print $2}' /proc/meminfo)"
RAM_BYTES="$((RAM_KB * 1024))"

DISK="$(select_primary_disk || true)"
DISK_MODEL=""
DISK_SIZE=0
if [ -n "${DISK}" ]; then
    DISK_MODEL="$(lsblk -dn -o MODEL "${DISK}" 2>/dev/null | xargs || true)"
    DISK_SIZE="$(lsblk -bdn -o SIZE "${DISK}" 2>/dev/null | tr -d ' ' || echo 0)"
fi

NICS_JSON="[]"
for p in /sys/class/net/*; do
    iface="$(basename "${p}")"
    [ "${iface}" = "lo" ] && continue
    [ -e "${p}/device" ] || continue
    mac="$(cat "${p}/address" 2>/dev/null | tr 'A-Z' 'a-z')"
    spd="$(cat "${p}/speed" 2>/dev/null || echo 0)"
    [[ "${spd}" =~ ^[0-9]+$ ]] || spd=0
    carrier="$(cat "${p}/carrier" 2>/dev/null || echo 0)"
    drv="$(ethtool -i "${iface}" 2>/dev/null | awk -F': ' '/^driver:/{print $2}' || true)"
    is_prim=false
    [ "${iface}" = "${MIST_ACTIVE_NIC}" ] && is_prim=true
    has_carrier=false
    [ "${carrier}" = "1" ] && has_carrier=true

    NICS_JSON="$(echo "${NICS_JSON}" | jq \
        --arg mac "${mac}" \
        --arg iface "${iface}" \
        --arg drv "${drv}" \
        --argjson spd "${spd}" \
        --argjson prim "${is_prim}" \
        --argjson car "${has_carrier}" \
        '. + [{mac_address:$mac,interface_name:$iface,driver:$drv,link_speed_mbps:$spd,is_primary:$prim,last_carrier:$car}]')"
done

BOARD=$(dmidecode -s baseboard-product-name 2>/dev/null | head -n1 || true)
DISKS=$(lsblk -bdJ -o NAME,MODEL,SERIAL,SIZE,TYPE,RM,RO,TRAN | jq '[.blockdevices[]|select(.type=="disk")|del(.type)]')
PAYLOAD="$(jq -n --arg board "$BOARD" --argjson disks "$DISKS" \
    --arg mac "${MIST_ACTIVE_MAC}" \
    --arg ip "${MIST_ACTIVE_IP}" \
    --arg arch "${ARCH}" \
    --arg boot "${BOOT_MODE}" \
    --arg mfg "${MFG}" \
    --arg prod "${PRODUCT}" \
    --arg serial "${SERIAL}" \
    --arg cpu "${CPU_MODEL}" \
    --argjson ram "${RAM_BYTES:-0}" \
    --arg dmodel "${DISK_MODEL}" \
    --argjson dsize "${DISK_SIZE:-0}" \
    --argjson nics "${NICS_JSON}" \
    '{board_model:$board,disks:$disks,primary_mac:$mac,ip_address:$ip,arch:$arch,boot_mode:$boot,manufacturer:$mfg,product_name:$prod,serial_number:$serial,cpu_model:$cpu,ram_bytes:$ram,disk_model:$dmodel,disk_size_bytes:$dsize,nics:$nics}')"

echo "Registering host ${MIST_ACTIVE_MAC} at ${MIST_SERVER}..."
curl -fsS --connect-timeout 5 --max-time 30 -X POST \
    -H "Content-Type: application/json" \
    -H "X-Mist-Agent-Token: ${MIST_AGENT_TOKEN}" \
    -d "${PAYLOAD}" \
    "${MIST_SERVER}/api/v1/agent/register" |
    jq -es 'if length == 1 and (.[0].id | type) == "number" and .[0].primary_mac then .[0]
            else error("Invalid registration response") end'
