#!/usr/bin/env bash
# Exercise the real prompts and the unattended path without touching host services.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/ip" <<'STUB'
#!/bin/sh
case "$*" in
    '-4 route show default') echo 'default via 192.0.2.1 dev ens18' ;;
    '-4 -o addr show dev ens18') echo '2: ens18 inet 192.0.2.10/24' ;;
    '-brief -4 addr show') echo 'ens18  UP  192.0.2.10/24' ;;
    *) exit 1 ;;
esac
STUB
cat >"$tmp/ss" <<'STUB'
#!/bin/sh
if [ "${BUSY:-0}" = 1 ]; then echo busy; fi
STUB
chmod +x "$tmp/ip" "$tmp/ss"
export PATH="$tmp:$PATH"
unset MIST_LANG MIST_NONINTERACTIVE NO_COLOR
export TERM=dumb
for lang in 1 2; do
    printf '%s\n' "$lang" '' 2 '' '' '' 8081 /images 2 12000 >"$tmp/answers"
    script -qec 'bash install.sh --plan' /dev/null <"$tmp/answers" >"$tmp/result"
    grep -F '1  Polski    2  English' "$tmp/result"
    grep -F 'http://192.0.2.10:8081' "$tmp/result"
    grep -F 'ens18  (proxy)' "$tmp/result"
    grep -F 'UDP 12000-12099' "$tmp/result"
    grep -E 'lab-[0-9a-f]{7,}' "$tmp/result"
    grep -F 'Admin        mist' "$tmp/result"
    grep -F 'OPNsense' "$tmp/result"
    if grep -Ei 'administrator (login|password)|login administratora|hasło administratora' "$tmp/result"; then exit 1; fi
    grep -F '/images' "$tmp/result"
    if [ "$lang" = 1 ]; then grep 'Tylko podgląd' "$tmp/result"; else grep 'Preview only' "$tmp/result"; fi
done
# Use a different address and keep lease assignment on OPNsense.
printf '%s\n' 1 1 1 '' '' 2 192.0.2.23 24 192.0.2.1 192.0.2.2 8081 /images 1 >"$tmp/answers"
TERM=xterm script -qec 'bash install.sh --plan' /dev/null <"$tmp/answers" >"$tmp/result"
grep -F '192.0.2.10/24 -> 192.0.2.23/24' "$tmp/result"
grep -F 'http://192.0.2.23:8081' "$tmp/result"
grep -F 'ens18  (external)' "$tmp/result"
grep -F '192.0.2.2' "$tmp/result"
grep -F $'\033[1;36m' "$tmp/result"
NO_COLOR=1 TERM=xterm script -qec 'bash install.sh --plan' /dev/null <"$tmp/answers" >"$tmp/result"
if grep -F $'\033[' "$tmp/result"; then exit 1; fi
export MIST_NONINTERACTIVE=1
bash install.sh --plan >"$tmp/result"
grep -E "Admin +mist$" "$tmp/result"
grep 'ens18  (external)' "$tmp/result"
grep '9000-9099' "$tmp/result"
reject() {
    if env "$@" bash install.sh --plan >"$tmp/result" 2>&1; then
        echo "Expected rejection of $*" >&2
        exit 1
    fi
    grep 'Installation stopped' "$tmp/result"
}
reject MIST_SERVER_IP=192.0.2.11
reject MIST_DISTRO=unsupported
reject MIST_ADDRESS_MODE=static MIST_SERVER_PREFIX=33
reject MIST_ADDRESS_MODE=static MIST_SERVER_GATEWAY=192.0.3.1 MIST_SERVER_DNS=192.0.2.1
reject MIST_ADDRESS_MODE=static MIST_SERVER_GATEWAY=192.0.2.1 MIST_SERVER_DNS=999.2.2.1
reject MIST_ADDRESS_MODE=static MIST_SERVER_IP=192.0.2.0 MIST_SERVER_DNS=192.0.2.1
for family in 'debian apt-get' 'ubuntu apt-get' 'linuxmint apt-get' 'rocky dnf' 'arch pacman' 'alpine apk'; do
    MIST_DISTRO=${family% *} bash install.sh --plan | grep -F "(${family#* })"
done
reject MIST_MCAST_BASE_PORT=1025
reject MIST_IMAGES_DIR=/etc
MIST_JOBS=3 bash install.sh --source --plan >"$tmp/result"
grep '3 jobs' "$tmp/result"
if MIST_JOBS=0 bash install.sh --source --plan >"$tmp/result" 2>&1; then exit 1; fi
grep 'Invalid job count' "$tmp/result"
reject BUSY=1
export MIST_PXE_MODE=dhcp MIST_DHCP_START=192.0.2.20 MIST_DHCP_END=192.0.2.99
reject MIST_CONFIRM_DHCP=no
export MIST_CONFIRM_DHCP=DHCP MIST_DHCP_GATEWAY=192.0.2.1 MIST_DHCP_DNS=192.0.2.5
reject MIST_DHCP_GATEWAY=192.0.2.20
reject MIST_DHCP_DNS=invalid
reject MIST_DHCP_START=192.0.2.5
bash install.sh --plan >"$tmp/result"
grep -E "Admin +mist$" "$tmp/result"
grep '192.0.2.20 - 192.0.2.99' "$tmp/result"

# A bad package must fail before extraction. No network or root access needed.
(
    source ./install.sh --check
    TMP_DIR=$tmp
    fetch() { printf 'invalid package' >"$TMP_DIR/$1"; }
    tar() { touch "$tmp/unpacked"; }
    if (download_lab) >"$tmp/result" 2>&1; then exit 1; fi
    grep 'Invalid archive SHA256' "$tmp/result"
    test ! -e "$tmp/unpacked"
)

# Updating must be explicitly requested on its own, in an interactive terminal.
bash install.sh --help | grep -F -- '--update'
if bash install.sh --update --source >"$tmp/result" 2>&1; then exit 1; fi
grep -F 'Use --update alone' "$tmp/result"
package="$tmp/mist-disks-amd64.gz"
if bash install.sh --update "$package" >"$tmp/result" 2>&1; then exit 1; fi
grep -F "Package not found on this server at '$package'" "$tmp/result"
if MIST_LANG=pl bash install.sh --update "$package" >"$tmp/result" 2>&1; then exit 1; fi
grep -F "Na serwerze brakuje pliku '$package'" "$tmp/result"
touch "$package"
if bash install.sh --update "$package" >"$tmp/result" 2>&1; then exit 1; fi
grep -F 'readable, non-empty package file' "$tmp/result"
printf 'test' >"$package"
if bash install.sh --update "$package" >"$tmp/result" 2>&1; then exit 1; fi
grep -F 'Run in a terminal' "$tmp/result"
if bash install.sh --update >"$tmp/result" 2>&1; then exit 1; fi
grep -F 'Run in a terminal' "$tmp/result"

# Test network changes against fake interfaces and files, never the CI host.
mkdir -p "$tmp/etc/network" "$tmp/etc/netplan" "$tmp/var/backups"
sed -e "s|/etc/|$tmp/etc/|g;s|/var/backups|$tmp/var/backups|g" scripts/install.sh >"$tmp/network-lib"
printf '%s\n' 'auto lo' 'iface lo inet loopback' 'allow-hotplug ens18' 'iface ens18 inet dhcp' \
    '# second card' 'auto ens19' 'iface ens19 inet dhcp' >"$tmp/original"
printf '%s\n' 'search example.test' 'nameserver 192.0.2.9' >"$tmp/resolver"
cp "$tmp/resolver" "$tmp/etc/resolv.conf"
cp "$tmp/original" "$tmp/etc/network/interfaces"
cat >"$tmp/network-test" <<'STUB'
#!/bin/sh
set -eu
MIST_INSTALL_LIBRARY=1
. "$tmp/network-lib"
BATCH=${2:-1}
TMP_DIR=$tmp
server=mock-mist
backend=$1
iface=ens18
cidr=192.0.2.10/24
server_gateway=192.0.2.1
server_dns=192.0.2.2
old_uuid=test-id
target=$tmp/etc/network/interfaces
if [ "$backend" = Netplan ]; then target=$tmp/etc/netplan/99-mist-ens18.yaml; fi
ifdown() { echo down >>"$tmp/network.log"; }
ifup() { echo up >>"$tmp/network.log"; }
nmcli() { echo "nmcli $*" >>"$tmp/network.log"; }
netplan() { echo "netplan $*" >>"$tmp/network.log"; }
dnsmasq() { [ "${FAIL_DNS:-0}" != 1 ]; }
apply_network
STUB
# The Debian fixture has a plain, unmanaged resolv.conf.
sed -i 's/if ! command -v resolvconf/if ! command -v mist-test-no-resolvconf/' "$tmp/network-lib"
printf '#!/bin/sh\nexit 0\n' >"$tmp/mock-mist"
chmod +x "$tmp/mock-mist"
export tmp
for backend in ifupdown Netplan NetworkManager; do
    if FAIL_DNS=1 bash "$tmp/network-test" "$backend"; then exit 1; fi
    cmp "$tmp/original" "$tmp/etc/network/interfaces"
    cmp "$tmp/resolver" "$tmp/etc/resolv.conf"
    test ! -e "$tmp/etc/netplan/99-mist-ens18.yaml"
done
grep 'nmcli connection up uuid test-id' "$tmp/network.log"

# Match the installer: stdin is /dev/null, replies arrive on /dev/tty.
# Bound the test in case a background terminal reader stops on SIGTTIN.
network_prompt() {
    MIST_LANG="$1" timeout 6 script -qec \
        'bash "$tmp/network-test" ifupdown 0 </dev/null' /dev/null >"$tmp/result"
}
for reply in n '' invalid; do
    if network_prompt pl <<<"$reply"; then exit 1; fi
    grep -F 'Anulowano zmianę sieci.' "$tmp/result"
    cmp "$tmp/original" "$tmp/etc/network/interfaces"
    cmp "$tmp/resolver" "$tmp/etc/resolv.conf"
done
for lang_reply in 'pl t' 'pl tak' 'en y' 'en yes'; do
    network_prompt "${lang_reply% *}" <<<"${lang_reply#* }"
    grep -F 'address 192.0.2.10/24' "$tmp/etc/network/interfaces"
    grep -F 'nameserver 192.0.2.2' "$tmp/etc/resolv.conf"
    cp "$tmp/original" "$tmp/etc/network/interfaces"
    cp "$tmp/resolver" "$tmp/etc/resolv.conf"
done
# Shorten only the fixture deadline and keep the terminal open without replying.
sed -i 's/set -- 90 sh -c/set -- 1 sh -c/' "$tmp/network-lib"
if network_prompt en < <(sleep 3); then exit 1; fi
grep -F 'Network confirmation timed out.' "$tmp/result"
cmp "$tmp/original" "$tmp/etc/network/interfaces"
cmp "$tmp/resolver" "$tmp/etc/resolv.conf"

sh "$tmp/network-test" ifupdown
grep 'iface ens19 inet dhcp' "$tmp/etc/network/interfaces"
grep 'address 192.0.2.10/24' "$tmp/etc/network/interfaces"
grep 'nameserver 192.0.2.2' "$tmp/etc/resolv.conf"
grep 'search example.test' "$tmp/etc/resolv.conf"
sh "$tmp/network-test" Netplan
grep -F 'addresses: [192.0.2.2]' "$tmp/etc/netplan/99-mist-ens18.yaml"
sh "$tmp/network-test" NetworkManager
grep -F 'ipv4.gateway 192.0.2.1 ipv4.dns 192.0.2.2' "$tmp/network.log"

bash scripts/test-client.sh
