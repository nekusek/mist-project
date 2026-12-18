#!/bin/bash
clear
echo "========================================================="
echo "  Mist Project — Hardware & Dual-NIC Diagnostics"
echo "========================================================="
echo "Kernel:      $(uname -r) ($(uname -m))"
echo "Firmware:    $([ -d /sys/firmware/efi ] && echo UEFI || echo Legacy-BIOS)"
echo "System:      $(dmidecode -s system-manufacturer 2>/dev/null | head -n1) $(dmidecode -s system-product-name 2>/dev/null | head -n1)"
echo "CPU:         $(awk -F: '/model name/{print $2; exit}' /proc/cpuinfo | xargs)"
echo "Memory:      $(awk '/MemTotal/{printf "%.1f GB", $2/1048576}' /proc/meminfo)"
echo "BOOTIF:      ${BOOTIF:-none}"
echo "Active NIC:  ${MIST_ACTIVE_NIC} (${MIST_ACTIVE_MAC}) -> ${MIST_ACTIVE_IP}"
echo ""
echo "--- Network Interfaces ---"
for p in /sys/class/net/*; do
    iface="$(basename "${p}")"
    [ "${iface}" = "lo" ] && continue
    [ -e "${p}/device" ] || continue
    mac="$(cat "${p}/address" 2>/dev/null)"
    car="$(cat "${p}/carrier" 2>/dev/null || echo 0)"
    spd="$(cat "${p}/speed" 2>/dev/null || echo 0)"
    drv="$(ethtool -i "${iface}" 2>/dev/null | awk -F': ' '/^driver:/{print $2}')"
    printf "  %-10s MAC: %-18s Driver: %-10s Carrier: %s  Speed: %s Mbps\n" "${iface}" "${mac}" "${drv:-?}" "${car}" "${spd}"
done
echo ""
echo "--- Block Devices ---"
lsblk -o NAME,SIZE,MODEL,TRAN,FSTYPE,LABEL
echo ""
echo "Type 'exit' to reboot, or run commands to debug:"
/bin/bash
