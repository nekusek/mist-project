#!/bin/bash

normalize_mac() {
    local m="${1,,}"
    m="${m//-/:}"
    if [[ "${m}" == 01:* ]] && [ "${#m}" -eq 20 ]; then
        m="${m#01:}"
    fi
    echo "${m}"
}

TARGET_MAC="$(normalize_mac "${BOOTIF:-}")"
IFACES=()

for p in /sys/class/net/*; do
    iface="$(basename "${p}")"
    [ "${iface}" = "lo" ] && continue
    [ -e "${p}/device" ] || continue
    ip link set dev "${iface}" up 2>/dev/null || true
    IFACES+=("${iface}")
done

if [ "${#IFACES[@]}" -eq 0 ]; then
    return 1 2>/dev/null || exit 1
fi

SELECTED=""
for attempt in $(seq 1 12); do
    if [ -n "${TARGET_MAC}" ]; then
        for iface in "${IFACES[@]}"; do
            mac="$(cat "/sys/class/net/${iface}/address" 2>/dev/null | tr 'A-Z' 'a-z')"
            carrier="$(cat "/sys/class/net/${iface}/carrier" 2>/dev/null || echo 0)"
            if [ "${mac}" = "${TARGET_MAC}" ] && [ "${carrier}" = "1" ]; then
                SELECTED="${iface}"
                break 2
            fi
        done
    fi

    best_iface=""
    best_speed=-1
    for iface in "${IFACES[@]}"; do
        carrier="$(cat "/sys/class/net/${iface}/carrier" 2>/dev/null || echo 0)"
        if [ "${carrier}" = "1" ]; then
            spd="$(cat "/sys/class/net/${iface}/speed" 2>/dev/null || echo 0)"
            [[ "${spd}" =~ ^[0-9]+$ ]] || spd=0
            if [ "${spd}" -gt "${best_speed}" ]; then
                best_speed="${spd}"
                best_iface="${iface}"
            fi
        fi
    done

    if [ -n "${best_iface}" ] && { [ -z "${TARGET_MAC}" ] || [ "${attempt}" -ge 5 ]; }; then
        SELECTED="${best_iface}"
        break
    fi

    sleep 1
done

if [ -z "${SELECTED}" ]; then
    return 1 2>/dev/null || exit 1
fi

export MIST_ACTIVE_NIC="${SELECTED}"
export MIST_ACTIVE_MAC="$(cat "/sys/class/net/${SELECTED}/address" 2>/dev/null | tr 'A-Z' 'a-z')"

echo "Active NIC: ${MIST_ACTIVE_NIC} (${MIST_ACTIVE_MAC})"
udhcpc -i "${MIST_ACTIVE_NIC}" -s /usr/local/bin/udhcpc.script -n -q -t 10 || return 1 2>/dev/null || exit 1

export MIST_ACTIVE_IP="$(ip -4 -o addr show dev "${MIST_ACTIVE_NIC}" | awk '{print $4}' | cut -d/ -f1 | head -n1)"
echo "Acquired IP: ${MIST_ACTIVE_IP}"
