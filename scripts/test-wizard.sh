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
unset MIST_LANG MIST_NONINTERACTIVE
for lang in 1 2; do
    printf '%s\n' "$lang" 2 '' '' '' 8081 /images 2 12000 operator >"$tmp/answers"
    script -qec 'bash install.sh --plan' /dev/null <"$tmp/answers" >"$tmp/result"
    grep -F '1  Polski    2  English' "$tmp/result"
    grep -F 'http://192.0.2.10:8081' "$tmp/result"
    grep -F 'ens18  (proxy)' "$tmp/result"
    grep -F 'UDP 12000-12099' "$tmp/result"
    grep -E 'lab-[0-9a-f]{7,}' "$tmp/result"
    grep -F 'operator' "$tmp/result"
    grep -F '/images' "$tmp/result"
    if [ "$lang" = 1 ]; then grep 'Tylko podgląd' "$tmp/result"; else grep 'Preview only' "$tmp/result"; fi
done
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
if bash install.sh --update >"$tmp/result" 2>&1; then exit 1; fi
grep -F 'Run in a terminal' "$tmp/result"
