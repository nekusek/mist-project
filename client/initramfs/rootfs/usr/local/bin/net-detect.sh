#!/bin/bash

mist_network() {
    local net="${MIST_SYS_NET:-/sys/class/net}" boot="${BOOTIF,,}" p nic mac speed rank ipaddr
    local start=$SECONDS end=$((SECONDS+65))
    local -a interfaces=() candidates
    boot=${boot//-/:}
    [[ ${#boot} == 20 ]] && boot=${boot#01:}
    for p in "$net"/*; do
        [[ -e "$p/device" && $(cat "$p/type") == 1 && ! -d "$p/wireless" ]] || continue
        nic=${p##*/}
        ip link set dev "$nic" up || continue
        interfaces+=("$nic")
    done
    (( ${#interfaces[@]} > 0 )) || return 1
    while ((SECONDS < end)); do
        candidates=()
        for nic in "${interfaces[@]}"; do
            p="$net/$nic"
            [[ $(cat "$p/carrier" 2>/dev/null) == 1 ]] || continue
            mac=$(cat "$p/address")
            speed=$(cat "$p/speed" 2>/dev/null)
            [[ $speed =~ ^[0-9]+$ ]] || speed=0
            rank=$speed
            if [[ ${mac,,} == "$boot" ]]; then
                rank=10000000
            elif [[ -n $boot ]] && ((SECONDS-start < ${MIST_LINK_GRACE:-8})); then
                continue
            fi
            candidates+=("$rank $nic $mac $speed")
        done
        if ((${#candidates[@]})); then
            while read -r rank nic mac speed; do
                ((SECONDS < end)) || break
                [[ $(cat "$net/$nic/carrier" 2>/dev/null) == 1 ]] || continue
                echo "DHCP: $nic ($mac, $speed Mbps)"
                if timeout "$((end-SECONDS+1))" udhcpc -i "$nic" -s /usr/local/bin/udhcpc.script -n -q -t 3 -T 3 </dev/null; then
                    ipaddr=$(ip -4 -o addr show dev "$nic" | awk 'NR==1 {split($4,a,"/");print a[1]}')
                    if [[ -n $ipaddr ]] && curl --interface "$nic" -fsS --connect-timeout 2 --max-time 4 "$MIST_SERVER/api/v1/health" >/dev/null; then
                        export MIST_ACTIVE_NIC="$nic" MIST_ACTIVE_MAC="$mac" MIST_ACTIVE_IP="$ipaddr" MIST_LINK_SPEED="$speed"
                        echo "Mist reachable via $nic ($ipaddr)"
                        return 0
                    fi
                fi
                ip -4 addr flush dev "$nic"
                ip route del default dev "$nic" 2>/dev/null || true
            done < <(printf '%s\n' "${candidates[@]}" | sort -rn)
        fi
        sleep 1
    done
    return 1
}
mist_network
