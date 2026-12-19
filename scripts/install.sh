#!/bin/sh
set -eu
export LC_ALL=C
detect_arch() {
    case "$(uname -m)" in
        x86_64|amd64) echo "amd64" ;;
        aarch64|arm64) echo "arm64" ;;
        *)
            echo "Unsupported architecture: $(uname -m)" >&2
            exit 1
            ;;
    esac
}

detect_distro() {
    if [ ! -r /etc/os-release ]; then
        echo "unknown"
        return
    fi
    . /etc/os-release
    case "${ID:-}" in
        debian|ubuntu|linuxmint|pop) echo "${ID}" ;;
        alpine) echo "alpine" ;;
        arch|endeavouros|manjaro) echo "arch" ;;
        rhel|rocky|almalinux|centos|fedora) echo "${ID}" ;;
        *)
            case "${ID_LIKE:-}" in
                *debian*) echo "debian" ;;
                *rhel*|*fedora*) echo "rhel" ;;
                *arch*) echo "arch" ;;
                *) echo "unknown" ;;
            esac
            ;;
    esac
}

detect_init() {
    if [ -d /run/systemd/system ]; then
        echo "systemd"
    elif [ -x /sbin/openrc ] || [ -d /run/openrc ]; then
        echo "openrc"
    else
        echo "unknown"
    fi
}

die() { printf 'Installation stopped. %s\n' "$*" >&2; exit 1; }

packages() {
    case "$DISTRO" in
        debian|ubuntu|linuxmint|pop)
            export DEBIAN_FRONTEND=noninteractive
            apt-get -o Acquire::Retries=2 update
            apt-get -o Acquire::Retries=2 install -y curl ca-certificates iproute2 jq dnsmasq-base udpcast
            ;;
        alpine)
            apk add --no-cache coreutils curl ca-certificates iproute2 jq dnsmasq
            apk add --no-cache udpcast || echo "Check the Alpine community repository for udpcast"
            ;;
        arch)
            pacman -S --noconfirm --needed curl ca-certificates iproute2 jq dnsmasq
            pacman -S --noconfirm --needed udpcast || echo "Check package availability for udpcast"
            ;;
        rhel|rocky|almalinux|centos|fedora)
            dnf install -y curl ca-certificates iproute jq dnsmasq
            dnf install -y udpcast || echo "Check package availability for udpcast"
            ;;
        *) die "Unsupported distribution $DISTRO" ;;
    esac
}

fetch() {
    echo "  $1"
    if [ -n "${MIST_ASSET_DIR:-}" ]; then
        cp "$MIST_ASSET_DIR/$1" "$TMP_DIR/$1"
    else
        for ipflag in --show-error -4; do
            curl "$ipflag" -fSL --proto '=https' --proto-redir '=https' \
                --max-time 300 --speed-limit 1024 --speed-time 15 --retry 2 \
                --retry-max-time 360 --connect-timeout 10 -o "$TMP_DIR/$1" "$BASE/$1" && return 0
            [ "$ipflag" = -4 ] || echo 'Retrying with IPv4'
        done
        return 1
    fi
}

verify() {
    [ -s "$TMP_DIR/$1" ] || die "Empty asset $1"
    hash=$(awk -v name="$1" '{sub(/^\*/, "", $2)} $2==name {print tolower($1)}' "$TMP_DIR/checksums.txt")
    [ "$hash" = "$(sha256sum "$TMP_DIR/$1" | awk '{print $1}')" ] || die "Incorrect or missing checksum for $1"
}

prompt() {
    if [ "$BATCH" = 1 ]; then
        printf '%s\n' "$2"
    else
        printf '%s [%s] ' "$1" "$2" >/dev/tty
        IFS= read -r answer </dev/tty || die "Cannot read terminal"
        printf '%s\n' "${answer:-$2}"
    fi
}

port_free() {
    sockets=$(ss -H -l -n "-$1" "sport = :$2")
    [ -z "$sockets" ] || die "Port $2 in use. Check ss -lnp before retrying."
}

configure() {
    echo "[2/6] Network and storage"
    ip -brief -4 addr show
    def=$(ip -4 route show default | awk '{print $5;exit}')
    iface=$(prompt 'PXE interface' "${MIST_PXE_IFACE:-$def}")
    multicast=$(prompt 'Multicast interface' "${MIST_MCAST_IFACE:-$iface}")
    for nic in "$iface" "$multicast"; do
        case "$nic" in ''|lo|*[!a-zA-Z0-9._-]*) die "Invalid interface $nic";; esac
        ip -4 -o addr show dev "$nic" | grep -q ' inet ' || die "$nic has no IPv4 address"
    done
    detected=$(ip -4 -o addr show dev "$iface" | awk 'NR==1 {split($4,a,"/");print a[1]}')
    ip4=$(prompt 'Server IPv4' "${MIST_SERVER_IP:-$detected}")
    ip -4 -o addr show dev "$iface" | awk '{print $4}' | cut -d/ -f1 | grep -Fxq -- "$ip4" || die "IP mismatch on $iface"
    port=$(prompt 'HTTP port' "${MIST_HTTP_PORT:-80}")
    case "$port" in ''|0*|*[!0-9]*) die 'Invalid port';; esac
    [ "$port" -le 65535 ] || die 'Invalid port'
    port_free t "$port"
    port_free u 69
    origin="http://$ip4"
    [ "$port" = 80 ] || origin="$origin:$port"
    images=$(prompt 'Image directory' "${MIST_IMAGES_DIR:-/var/lib/mist/images}")
    case "$images" in /|*/../*|*/..|*[!a-zA-Z0-9._/-]*) die 'Unsafe image directory';; /*) ;; *) die 'Use an absolute image directory';; esac
    case "$(realpath -m "$images")/" in /var/lib/mist/tftp/*|/etc/*|/usr/*|/proc/*|/dev/*|/sys/*|//) die 'Unsafe image directory';; esac
    mode=$(prompt 'Address service (external, proxy, dhcp)' "${MIST_PXE_MODE:-external}")
    start='' end=''
    case "$mode" in
        external) ;;
        proxy) port_free u 67; port_free u 4011 ;;
        dhcp)
            port_free u 67
            [ "$(prompt 'Isolated VLAN only. Type DHCP to authorize address leases' "${MIST_CONFIRM_DHCP:-no}")" = DHCP ] || die 'DHCP was not authorized'
            start=$(prompt 'First lease address' "${MIST_DHCP_START:-}")
            end=$(prompt 'Last lease address' "${MIST_DHCP_END:-}")
            ;;
        *) die 'Unknown DHCP mode' ;;
    esac
    admin=$(prompt 'Administrator' "${MIST_ADMIN_USER:-admin}")
    case "$admin" in ''|*[!a-zA-Z0-9._-]*) die 'Invalid username';; esac
    if [ -n "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        password=$(cat "$MIST_ADMIN_PASSWORD_FILE")
    else
        [ "$BATCH" = 0 ] || die 'Set MIST_ADMIN_PASSWORD_FILE for batch installs'
        printf 'Administrator password (8-72 bytes) ' >/dev/tty
        tty_state=$(stty -g </dev/tty)
        stty -echo </dev/tty
        IFS= read -r password </dev/tty
        stty "$tty_state" </dev/tty
        tty_state=''
        printf '\n' >/dev/tty
    fi
    case "$password" in *'
'*) die 'Use a single-line password';; esac
    [ "${#password}" -ge 8 ] && [ "${#password}" -le 72 ] || die 'Invalid password length'
}

stage() {
    echo "[3/6] Staging $REPO assets and checking SHA256"
    server="mist-server-linux-$ARCH"
    client='snponly.efi ipxe.efi undionly.kpxe vmlinuz-mist initramfs-mist.cpio.zst'
    fetch checksums.txt
    for name in "$server" $client; do fetch "$name"; verify "$name"; done
    if ! command -v udp-sender >/dev/null; then
        fetch "udp-sender-linux-$ARCH" || die 'Install udpcast before retrying'
        verify "udp-sender-linux-$ARCH"
    fi
    jq -n --arg url "$origin" --arg port ":$port" --arg dir "$images" \
        --arg nic "$iface" --arg mc "$multicast" --arg mode "$mode" --arg repo "$REPO" \
        --arg start "$start" --arg end "$end" \
        '{listen_addr:$port,public_url:$url,images_dir:$dir,tftp_dir:"/var/lib/mist/tftp",
          data_dir:"/var/lib/mist",db_path:"/var/lib/mist/mist.db",pxe_interface:$nic,
          pxe_mode:$mode,dhcp_start:$start,dhcp_end:$end,mcast_interface:$mc,
          mcast_base_port:9000,github_repo:$repo}' >"$TMP_DIR/config.json"
    chmod 0755 "$TMP_DIR/$server"
    "$TMP_DIR/$server" -config "$TMP_DIR/config.json" network >"$TMP_DIR/pxe.conf" || die 'Requires a Mist build with the network command'
    dnsmasq --test -C "$TMP_DIR/pxe.conf"
}

install_files() {
    echo "[4/6] Installing the verified server, boot files and admin account"
    [ -d /usr/local/bin ] || install -d -m 0755 /usr/local/bin
    install -d -m 0751 /var/lib/mist
    install -d -m 0755 /var/lib/mist/tftp
    install -d -m 0750 /etc/mist
    [ -d "$images" ] || install -d -m 0750 "$images"
    install -m 0755 "$TMP_DIR/$server" /usr/local/bin/mist
    if [ -f "$TMP_DIR/udp-sender-linux-$ARCH" ]; then
        install -m 0755 "$TMP_DIR/udp-sender-linux-$ARCH" /usr/local/bin/udp-sender
    fi
    for name in $client; do install -m 0644 "$TMP_DIR/$name" /var/lib/mist/tftp/; done
    install -m 0644 "$TMP_DIR/pxe.conf" /etc/mist/pxe.conf
    install -m 0600 "$TMP_DIR/config.json" /etc/mist/config.json
    printf '%s\n' "$password" | /usr/local/bin/mist -config /etc/mist/config.json reset-password "$admin" -
    unset password
    if command -v restorecon >/dev/null; then
        restorecon -Rv /usr/local/bin/mist /etc/mist /var/lib/mist/tftp
        echo 'Check SELinux TFTP read access and investigate any AVC denials before PXE boot.'
    fi
}

services() {
    echo "[5/6] Enabling Mist and its own dnsmasq instance"
    if [ "$INIT_SYS" = systemd ]; then
        cat >/etc/systemd/system/mist.service <<'EOF'
[Unit]
Description=Mist Project PXE Imaging & Multicast Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/mist -config /etc/mist/config.json serve
Restart=on-failure
UMask=0077
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
KillMode=control-group
CapabilityBoundingSet=CAP_NET_BIND_SERVICE CAP_NET_RAW
RestartSec=5
LimitNOFILE=65536
AmbientCapabilities=CAP_NET_BIND_SERVICE CAP_NET_RAW

[Install]
WantedBy=multi-user.target
EOF
        cat >/etc/systemd/system/mist-pxe.service <<'EOF'
[Unit]
Description=Mist boot services
After=network-online.target mist.service
Wants=network-online.target
[Service]
ExecStart=/usr/sbin/dnsmasq --keep-in-foreground --conf-file=/etc/mist/pxe.conf --pid-file=/run/mist-pxe.pid
Restart=on-failure
[Install]
WantedBy=multi-user.target
EOF
        systemctl daemon-reload
        systemctl enable --now mist mist-pxe
    else
        cat >/etc/init.d/mist <<'EOF'
#!/sbin/openrc-run

name="mist"
description="Mist Project PXE Imaging & Multicast Server"
command="/usr/local/bin/mist"
command_args="-config /etc/mist/config.json serve"
command_background=true
pidfile="/run/mist.pid"
output_log="/var/log/mist.log"
error_log="/var/log/mist.err"

depend() {
    need net
    after firewall
}
EOF
        cat >/etc/init.d/mist-pxe <<'EOF'
#!/sbin/openrc-run
command="/usr/sbin/dnsmasq"
command_args="--conf-file=/etc/mist/pxe.conf --pid-file=/run/mist-pxe.pid"
pidfile="/run/mist-pxe.pid"
depend() {
    need net
    after mist
}
EOF
        chmod 0755 /etc/init.d/mist /etc/init.d/mist-pxe
        for service in mist mist-pxe; do
            rc-update add "$service" default
            rc-service "$service" start
        done
    fi
    echo "[6/6] Checking API readiness"
    curl --noproxy '*' -fsS --max-time 5 --retry 5 --retry-connrefused "$origin/api/v1/auth/me" | jq -e '.setup_required==false' >/dev/null || die 'Check service logs and local firewall'
    if [ "$INIT_SYS" = systemd ]; then systemctl is-active --quiet mist-pxe; else rc-service mist-pxe status; fi
    echo "Mist is ready at $origin"
    echo "Admin $admin | Images $images | PXE $iface ($mode) | Multicast $multicast"
    echo "Review firewall rules for trusted VLANs only. TCP $port, UDP 69 and 9000-9099, IGMP. Proxy adds UDP 67/4011, DHCP adds UDP 67."
    echo "Install log $log"
}

cleanup() {
    if [ -n "${tty_state:-}" ]; then stty "$tty_state" </dev/tty; fi
    if [ -n "${TMP_DIR:-}" ]; then rm -rf "$TMP_DIR"; fi
}

main() {
    ARCH=$(detect_arch)
    DISTRO=$(detect_distro)
    INIT_SYS=$(detect_init)
    printf 'Mist Project  /  %s  /  %s  /  %s\n' "$DISTRO" "$ARCH" "$INIT_SYS"
    case "${1:-}" in
        --check) if command -v ip >/dev/null; then ip -brief -4 addr show; fi; return 0 ;;
        '') ;;
        *) die 'Usage: install.sh [--check]' ;;
    esac
    [ "$(id -u)" -eq 0 ] || die 'Run as root'
    if [ -e /etc/mist/config.json ]; then
        echo "Existing installation preserved. Use mist update for a compatible release."
        jq -r '.public_url' /etc/mist/config.json
        return 0
    fi
    for existing in /var/lib/mist/mist.db /usr/local/bin/mist /etc/mist/pxe.conf /var/lib/mist/tftp/mist.ipxe /etc/systemd/system/mist.service /etc/init.d/mist; do
        [ ! -e "$existing" ] || die "Review existing installation at $existing before proceeding"
    done
    [ "$INIT_SYS" != unknown ] || die 'Requires systemd or OpenRC'
    BATCH=${MIST_NONINTERACTIVE:-0}
    if [ "$BATCH" != 1 ]; then
        ( : </dev/tty ) 2>/dev/null || die 'No terminal. Set MIST_NONINTERACTIVE=1 and MIST_ADMIN_PASSWORD_FILE.'
    fi
    umask 077
    REPO=${MIST_REPO:-nekusek/mist-project}
    BASE="https://github.com/$REPO/releases/latest/download"
    TMP_DIR=$(mktemp -d)
    trap cleanup EXIT
    trap 'exit 1' HUP INT TERM
    log=$(mktemp /var/log/mist-install.XXXXXX)
    mkfifo "$TMP_DIR/events"
    tee -a "$log" <"$TMP_DIR/events" &
    exec >"$TMP_DIR/events" 2>&1
    echo "[1/6] Installing dependencies. Log $log"
    packages
    [ -x /usr/sbin/dnsmasq ] || die "Expected /usr/sbin/dnsmasq"
    configure
    stage
    install_files
    services
}

main "$@" </dev/null
