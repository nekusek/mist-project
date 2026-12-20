#!/bin/sh
set +x
set -eu
export LC_ALL=C
# A non-login su shell on Debian can inherit a PATH without administrative tools.
export PATH="${PATH:-/usr/bin:/bin}:/usr/local/sbin:/usr/sbin:/sbin"
detect_arch() {
    case "$(uname -m)" in
        x86_64|amd64) echo "amd64" ;;
        aarch64|arm64) echo "arm64" ;;
        *)
            die "Unsupported architecture $(uname -m)" "Nieobsługiwana architektura $(uname -m)"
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

# Keep this file self-contained for sh -s installations.
msg() {
    if [ "${MIST_LANG:-en}" = pl ]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi
}

die() { msg "Installation stopped. $1" "Instalacja zatrzymana. ${2:-$1}" >&2; exit 1; }

step() {
    current=$(( ${current:-0} + 1 ))
    printf '\n[%s/%s] %s\n' "$current" "${total:-5}" "$(msg "$1" "$2")"
}

welcome() {
    color='' plain=''
    if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-}" != dumb ]; then
        color=$(printf '\033[1;36m')
        plain=$(printf '\033[0m')
    fi
    printf '%s' "$color"
    cat <<'LOGO'

        __  __  ___  ____  _____
   ~~~ |  \/  ||_ _|/ ___||_   _|
    ~~ | |\/| | | | \___ \  | |
     ~ | |  | | | |  ___) | | |
       |_|  |_||___||____/  |_|

LOGO
    printf '%s' "$plain"
    if [ "$BATCH" = 0 ] && [ -z "${MIST_LANG:-}" ]; then
        while :; do
            lang=$(prompt '1  Polski    2  English' 1)
            case "$lang" in 1|pl) MIST_LANG=pl; break;; 2|en) MIST_LANG=en; break;; esac
        done
    fi
    case "${MIST_LANG:-en}" in pl|en) ;; *) die 'MIST_LANG = pl / en';; esac
}

show_addresses() {
    if command -v ip >/dev/null; then
        ip -brief -4 addr show 2>/dev/null || ip -4 addr show
    fi
}

ask() { prompt "$(msg "$1" "$2")" "$3"; }

confirm() {
    [ "$BATCH" = 0 ] || return 0
    case "$(ask "$1 (y/N)" "$2 (t/N)" n)" in
        y|Y|yes|t|T|tak) ;;
        *) msg 'Cancelled.' 'Anulowano.'; exit 0 ;;
    esac
}

packages() {
    case "$DISTRO" in
        debian|ubuntu|linuxmint|pop)
            export DEBIAN_FRONTEND=noninteractive
            apt-get -o Acquire::Retries=2 update
            apt-get -o Acquire::Retries=2 install -y curl ca-certificates iproute2 jq dnsmasq-base udpcast
            ;;
        alpine)
            apk add --no-cache coreutils curl ca-certificates iproute2 jq dnsmasq
            apk add --no-cache udpcast || msg 'Check the Alpine community repository for udpcast' 'Sprawdź pakiet udpcast w Alpine community'
            ;;
        arch)
            pacman -S --noconfirm --needed curl ca-certificates iproute2 jq dnsmasq
            pacman -S --noconfirm --needed udpcast || msg 'Check package availability for udpcast' 'Sprawdź dostępność udpcast'
            ;;
        rhel|rocky|almalinux|centos|fedora)
            dnf install -y curl ca-certificates iproute jq dnsmasq
            dnf install -y udpcast || msg 'Check package availability for udpcast' 'Sprawdź dostępność udpcast'
            ;;
        *) die "Unsupported distribution $DISTRO" "Nieobsługiwany system $DISTRO" ;;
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
            [ "$ipflag" = -4 ] || msg 'Retrying with IPv4' 'Ponawiam przez IPv4'
        done
        return 1
    fi
}

verify() {
    [ -s "$TMP_DIR/$1" ] || die "Empty asset $1" "Pusty plik $1"
    hash=$(awk -v name="$1" '{sub(/^\*/, "", $2)} $2==name {print tolower($1)}' "$TMP_DIR/checksums.txt")
    [ "$hash" = "$(sha256sum "$TMP_DIR/$1" | awk '{print $1}')" ] || die "Incorrect or missing checksum for $1" "Brak lub błędna suma kontrolna pliku $1"
}

prompt() {
    if [ "$BATCH" = 1 ]; then
        printf '%s\n' "$2"
    else
        if [ -n "$2" ]; then printf '%s [%s] ' "$1" "$2" >/dev/tty
        else printf '%s ' "$1" >/dev/tty; fi
        IFS= read -r answer </dev/tty || die "Cannot read terminal" "Nie można odczytać terminala"
        printf '%s\n' "${answer:-$2}"
    fi
}

port_free() {
    sockets=$(ss -H -l -n "-$1" "sport = :$2")
    [ -z "$sockets" ] || die "Port $2 in use. Check ss -lnp." "Port $2 jest zajęty. Sprawdź ss -lnp."
}

# Fail before a long build. Mist also validates the pool when generating pxe.conf.
check_pool() {
    awk -v net="$cidr" -v first="$start" -v last="$end" -v gw="$gateway" -v dns="$dns" '
        function addr(s, a,i,x) {
            if (split(s,a,".") != 4) exit 1
            for (i=1;i<=4;i++) {
                if (a[i] !~ /^(0|[1-9][0-9]*)$/ || a[i]>255) exit 1
                x=x*256+a[i]
            }
            return x
        }
        BEGIN {
            split(net,n,"/"); ip=addr(n[1]); size=2^(32-n[2])
            low=int(ip/size)*size; high=low+size-1
            a=addr(first); b=addr(last)
            if (a<=low || b>=high || a>b || (a<=ip && ip<=b)) exit 1
            if (gw!="") {
                g=addr(gw)
                if (g<=low || g>=high || (a<=g && g<=b)) exit 1
            }
            if (dns!="") {
                d=addr(dns)
                if (d<2^24 || int(d/2^24)==127 || d>=224*2^24 || d==low || d==high || (a<=d && d<=b)) exit 1
            }
        }' || die 'Check the DHCP pool, gateway and DNS.' 'Sprawdź pulę DHCP, bramę i DNS.'
}

configure() {
    msg 'Network and storage' 'Sieć i magazyn obrazów'
    show_addresses
    profile=$(ask '1 Standard   2 Advanced' '1 Standardowa   2 Zaawansowana' "${MIST_PROFILE:-1}")
    case "$profile" in 1|2) ;; *) die 'Choose 1 or 2.' 'Wybierz 1 lub 2.';; esac
    def=$(ip -4 route show default | awk 'NR==1 {for(i=1;i<NF;i++) if($i=="dev") print $(i+1)}')
    iface=$(ask 'PXE interface' 'Interfejs PXE' "${MIST_PXE_IFACE:-$def}")
    multicast=$(ask 'Multicast interface' 'Interfejs multicastu' "${MIST_MCAST_IFACE:-$iface}")
    for nic in "$iface" "$multicast"; do
        case "$nic" in ''|lo|*[!a-zA-Z0-9._-]*) die "Invalid interface $nic" "Nieprawidłowy interfejs $nic";; esac
        ip -4 -o addr show dev "$nic" | grep -q ' inet ' || die "$nic has no IPv4 address" "Brak IPv4 na $nic"
    done
    detected=$(ip -4 -o addr show dev "$iface" | awk 'NR==1 {split($4,a,"/");print a[1]}')
    ip4=$(ask 'Server IPv4' 'IPv4 serwera' "${MIST_SERVER_IP:-$detected}")
    cidr=$(ip -4 -o addr show dev "$iface" | awk -v ip="$ip4" '{split($4,a,"/"); if (ip==a[1]) print $4}')
    [ -n "$cidr" ] || die "IP mismatch on $iface" "Adres nie należy do $iface"
    port=$(ask 'HTTP port' 'Port HTTP' "${MIST_HTTP_PORT:-80}")
    case "$port" in ''|0*|*[!0-9]*) die 'Invalid port' 'Nieprawidłowy port';; esac
    [ "$port" -le 65535 ] || die 'Invalid port' 'Nieprawidłowy port'
    port_free t "$port"
    port_free u 69
    origin="http://$ip4"
    [ "$port" = 80 ] || origin="$origin:$port"
    images=$(ask 'Image directory, e.g. /images' 'Katalog obrazów, np. /images' "${MIST_IMAGES_DIR:-/var/lib/mist/images}")
    case "$images" in /|*/../*|*/..|*[!a-zA-Z0-9._/-]*) die 'Unsafe image directory' 'Niedozwolony katalog obrazów';; /*) ;; *) die 'Use an absolute path' 'Podaj ścieżkę bezwzględną';; esac
    real_images=$(realpath -m "$images")
    case "$real_images/" in /var/lib/mist/tftp/*|/etc/*|/usr/*|/proc/*|/dev/*|/sys/*|/root/*|/home/*|/tmp/*|/var/tmp/*|//) die 'Unsafe or inaccessible image directory' 'Niedozwolony lub niedostępny katalog obrazów';; esac
    if [ -e "$images" ] && [ ! -d "$images" ]; then die 'Expected a directory' 'Wskaż katalog'; fi

    msg '  1  external   Existing DHCP supplies addresses and boot options (recommended)' \
        '  1  external   Obecny DHCP podaje adresy i opcje rozruchu (zalecane)'
    msg '  2  proxy      Existing DHCP supplies addresses, Mist supplies PXE options' \
        '  2  proxy      Obecny DHCP podaje adresy, Mist podaje opcje PXE'
    msg '  3  dhcp       Mist assigns addresses on an isolated VLAN only' \
        '  3  dhcp       Mist przydziela adresy tylko w odizolowanym VLAN-ie'
    mode=$(ask 'DHCP mode' 'Tryb DHCP' "${MIST_PXE_MODE:-external}")
    start='' end='' gateway='' dns=''
    case "$mode" in
        1|external) mode=external ;;
        2|proxy) mode=proxy; port_free u 67; port_free u 4011 ;;
        3|dhcp)
            mode=dhcp
            port_free u 67
            [ "$(ask 'Type DHCP to authorize leases' 'Wpisz DHCP, aby zezwolić na przydzielanie adresów' "${MIST_CONFIRM_DHCP:-no}")" = DHCP ] || die 'DHCP was not authorized' 'Brak zgody na DHCP'
            start=$(ask 'First lease address' 'Pierwszy adres puli' "${MIST_DHCP_START:-}")
            end=$(ask 'Last lease address' 'Ostatni adres puli' "${MIST_DHCP_END:-}")
            gateway=$(ask 'Gateway IPv4 (optional)' 'IPv4 bramy (opcjonalnie)' "${MIST_DHCP_GATEWAY:-}")
            dns=$(ask 'DNS IPv4 (optional)' 'IPv4 DNS (opcjonalnie)' "${MIST_DHCP_DNS:-}")
            check_pool
            ;;
        *) die 'Unknown DHCP mode' 'Nieznany tryb DHCP' ;;
    esac
    mcast_port=${MIST_MCAST_BASE_PORT:-9000}
    jobs=${MIST_JOBS:-4}
    if [ "$profile" = 2 ]; then
        mcast_port=$(ask 'First multicast UDP port (even)' 'Pierwszy port UDP multicastu (parzysty)' "$mcast_port")
        if [ "${source_build:-0}" = 1 ]; then
            jobs=$(ask 'Parallel build jobs (1-64)' 'Równoległe zadania kompilacji (1-64)' "$jobs")
        fi
    fi
    if [ "${source_build:-0}" = 1 ]; then
        case "$jobs" in [1-9]|[1-5][0-9]|6[0-4]) ;; *) die 'Invalid job count' 'Błędna liczba zadań';; esac
    fi
    case "$mcast_port" in ''|0*|*[!0-9]*) die 'Invalid UDP port' 'Błędny port UDP';; esac
    [ "$mcast_port" -ge 1024 ] && [ "$mcast_port" -le 65436 ] && [ $((mcast_port % 2)) -eq 0 ] || die 'Choose an even port in 1024-65436' 'Wybierz parzysty port od 1024 do 65436'
    mcast_last=$((mcast_port+99))
    admin=$(ask 'Administrator login' 'Login administratora' "${MIST_ADMIN_USER:-admin}")
    case "$admin" in ''|*[!a-zA-Z0-9._-]*) die 'Invalid username' 'Nieprawidłowy login';; esac
}

summary() {
    msg '----- Installation plan -----' '----- Plan instalacji -----'
    printf '  WWW          %s\n  PXE / TFTP   %s  (%s)\n  Multicast    %s  UDP %s-%s\n' \
        "$origin" "$iface" "$mode" "$multicast" "$mcast_port" "$mcast_last"
    if [ "$mode" = dhcp ]; then
        printf '  DHCP         %s - %s\n  %-12s %s\n  DNS          %s\n' "$start" "$end" "$(msg Gateway Brama)" "${gateway:--}" "${dns:--}"
    fi
    printf '  %-12s %s\n  Admin        %s\n' "$(msg Images Obrazy)" "$images" "$admin"
    msg '  Packages     curl, CA certificates, iproute2, jq, dnsmasq, udpcast' '  Pakiety      curl, certyfikaty CA, iproute2, jq, dnsmasq, udpcast'
    msg '  Services     mist, mist-pxe (dnsmasq)' '  Usługi       mist, mist-pxe (dnsmasq)'
    if [ "$source_build" = 1 ]; then
        msg "  Local build  Docker, cpio, zstd, kmod, iPXE, Linux, Alpine, React, Go ($jobs jobs)" \
            "  Kod lokalny  Docker, cpio, zstd, kmod, iPXE, Linux, Alpine, React, Go ($jobs zadań)"
        msg 'Docker may change host firewall rules. Allow several GB of free disk space.' \
            'Docker może zmienić reguły zapory hosta. Zapewnij kilka GB wolnego miejsca.'
    elif [ "$lab_build" = 1 ]; then
        msg "  Mist Lab     $LAB_TAG · 39 MiB · prebuilt amd64 · no Docker" \
            "  Mist Lab     $LAB_TAG · 39 MiB · gotowe pliki amd64 · bez Dockera"
    else
        msg "  Assets       ${MIST_ASSET_DIR:-$BASE}" "  Pliki        ${MIST_ASSET_DIR:-$BASE}"
    fi
    msg 'HTTP is unencrypted. Use a trusted lab network.' 'HTTP jest nieszyfrowany. Użyj zaufanej sieci testowej.'
}

credentials() {
    if [ -n "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        password=$(cat "$MIST_ADMIN_PASSWORD_FILE")
    else
        [ "$BATCH" = 0 ] || die 'Set MIST_ADMIN_PASSWORD_FILE for batch installs' 'Ustaw MIST_ADMIN_PASSWORD_FILE'
        tty_state=$(stty -g </dev/tty)
        stty -echo </dev/tty
        password=$(ask 'Administrator password (8-72 bytes)' 'Hasło administratora (8–72 bajty)' '')
        printf '\n' >/dev/tty
        repeat=$(ask 'Repeat password' 'Powtórz hasło' '')
        stty "$tty_state" </dev/tty
        tty_state=''
        printf '\n' >/dev/tty
        [ "$password" = "$repeat" ] || die 'Passwords differ' 'Hasła nie są identyczne'
        unset repeat
    fi
    case "$password" in *'
'*) die 'Use a single-line password' 'Podaj hasło w jednym wierszu';; esac
    [ "${#password}" -ge 8 ] && [ "${#password}" -le 72 ] || die 'Invalid password length' 'Błędna długość hasła'
}

stage() {
    step 'Checking SHA256 and testing PXE configuration' 'Sprawdzanie sum SHA256 i konfiguracji PXE'
    server="mist-server-linux-$ARCH"
    client='snponly.efi ipxe.efi undionly.kpxe vmlinuz-mist initramfs-mist.cpio.zst'
    fetch checksums.txt
    for name in "$server" $client; do fetch "$name"; verify "$name"; done
    if ! command -v udp-sender >/dev/null; then
        [ "${source_build:-0}" = 0 ] || die 'Missing udp-sender from udpcast' 'Brak udp-sender z pakietu udpcast'
        fetch "udp-sender-linux-$ARCH" || die 'Install udpcast before retrying' 'Zainstaluj udpcast i ponów próbę'
        verify "udp-sender-linux-$ARCH"
    fi
    jq -n --arg url "$origin" --arg port ":$port" --arg dir "$images" \
        --arg nic "$iface" --arg mc "$multicast" --arg mode "$mode" --arg repo "$REPO" \
        --arg start "$start" --arg end "$end" --arg gw "$gateway" --arg dns "$dns" --argjson base "$mcast_port" \
        '{listen_addr:$port,public_url:$url,images_dir:$dir,tftp_dir:"/var/lib/mist/tftp",
          data_dir:"/var/lib/mist",db_path:"/var/lib/mist/mist.db",pxe_interface:$nic,
          pxe_mode:$mode,dhcp_start:$start,dhcp_end:$end,mcast_interface:$mc,
          dhcp_gateway:$gw,dhcp_dns:$dns,mcast_base_port:$base,github_repo:$repo}' >"$TMP_DIR/config.json"
    chmod 0755 "$TMP_DIR/$server"
    "$TMP_DIR/$server" -config "$TMP_DIR/config.json" network >"$TMP_DIR/pxe.conf" || die 'Check network settings and Mist version' 'Sprawdź konfigurację sieci i wersję Mist'
    dnsmasq --test -C "$TMP_DIR/pxe.conf"
}

install_files() {
    step 'Installing server, boot files and admin account' 'Instalowanie serwera, plików rozruchowych i konta administratora'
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
        msg 'Check SELinux TFTP access and AVC denials before PXE boot.' 'Przed rozruchem PXE sprawdź dostęp SELinux do TFTP i odmowy AVC.'
    fi
}

services() {
    step 'Starting mist and mist-pxe (dnsmasq)' 'Uruchamianie mist i mist-pxe (dnsmasq)'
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
    step 'Checking the API and PXE service' 'Sprawdzanie API i usługi PXE'
    curl --noproxy '*' -fsS --max-time 5 --retry 5 --retry-connrefused "$origin/api/v1/auth/me" | jq -e '.setup_required==false' >/dev/null || die 'Check service logs and local firewall' 'Sprawdź dziennik usług i lokalną zaporę'
    if [ "$INIT_SYS" = systemd ]; then systemctl is-active --quiet mist-pxe; else rc-service mist-pxe status; fi
    msg "Mist is ready at $origin" "Panel Mist jest dostępny pod adresem $origin"
    msg "Admin $admin | Images $images | PXE $iface ($mode) | Multicast $multicast" "Login $admin | Obrazy $images | PXE $iface ($mode) | Multicast $multicast"
    if [ "$mode" = external ]; then
        msg "On your DHCP server set next-server to $ip4." "Na serwerze DHCP ustaw next-server na $ip4."
        echo '  UEFI x64  snponly.efi   |   BIOS  undionly.kpxe'
    fi
    msg "Check firewall rules for trusted VLANs only." "Sprawdź reguły zapory dla zaufanych VLAN-ów."
    echo "TCP $port | UDP 69, $mcast_port-$mcast_last | IGMP"
    case "$mode" in proxy) echo 'ProxyDHCP UDP 67/4011';; dhcp) echo 'DHCP UDP 67';; esac
    msg "Install log $log" "Dziennik instalacji $log"
}

cleanup() {
    result=$?
    if [ -n "${tty_state:-}" ]; then stty "$tty_state" </dev/tty; fi
    if [ -n "${build_container:-}" ]; then docker rm "$build_container" >/dev/null || :; fi
    if [ -n "${TMP_DIR:-}" ]; then rm -rf "$TMP_DIR"; fi
    if [ "$result" != 0 ] && [ -n "${log:-}" ]; then
        msg "Failed at step $current/$total. Log $log" "Błąd na etapie $current/$total. Dziennik $log" >&2
    fi
}

main() {
    source_build=0 lab_build=0
    current=0 total=5
    if [ "${1:-}" = --checkout ] && command -v build_checkout >/dev/null; then
        source_build=1 total=7
        shift
    elif [ "${1:-}" = --lab ] && command -v download_lab >/dev/null; then
        lab_build=1 total=6
        shift
    fi
    action=${1:-install}
    case "$action" in
        --help|-h) echo 'Mist  [--check | --plan]  MIST_LANG=pl|en'; return 0 ;;
        --check|--plan|install) ;;
        *) die 'Usage: [--check | --plan]' 'Użycie: [--check | --plan]' ;;
    esac
    [ "$#" -le 1 ] || die 'Too many arguments' 'Zbyt wiele argumentów'
    BATCH=${MIST_NONINTERACTIVE:-0}
    case "$BATCH" in 0|1) ;; *) die 'MIST_NONINTERACTIVE = 0 / 1';; esac
    if [ "$action" != --check ]; then
        if [ "$BATCH" = 0 ]; then
            ( : </dev/tty ) 2>/dev/null || die 'No terminal. Set MIST_NONINTERACTIVE=1 and MIST_ADMIN_PASSWORD_FILE.' 'Brak terminala. Ustaw MIST_NONINTERACTIVE=1 i MIST_ADMIN_PASSWORD_FILE.'
        fi
        welcome
    fi
    ARCH=$(detect_arch)
    DISTRO=$(detect_distro)
    INIT_SYS=$(detect_init)
    printf 'Mist Project  /  %s  /  %s  /  %s\n\n' "$DISTRO" "$ARCH" "$INIT_SYS"
    if [ "$action" = --check ]; then show_addresses; return 0; fi
    if [ "$lab_build" = 1 ] && [ "$ARCH" != amd64 ]; then
        die 'Mist Lab requires amd64.' 'Mist Lab wymaga architektury amd64.'
    fi
    if [ "$action" = install ]; then
        [ "$(id -u)" -eq 0 ] || die 'Run as root' 'Uruchom jako root'
        if [ -e /etc/mist/config.json ]; then
            msg 'Existing installation preserved.' 'Zachowano istniejącą instalację.'
            if command -v jq >/dev/null; then jq -r '.public_url' /etc/mist/config.json; fi
            return 0
        fi
        for existing in /var/lib/mist/mist.db /usr/local/bin/mist /etc/mist/pxe.conf /var/lib/mist/tftp/mist.ipxe /etc/systemd/system/mist.service /etc/systemd/system/mist-pxe.service /etc/init.d/mist /etc/init.d/mist-pxe; do
            [ ! -e "$existing" ] || die "Review existing installation at $existing" "Sprawdź poprzednią instalację w $existing"
        done
        [ "$INIT_SYS" != unknown ] || die 'Requires systemd or OpenRC' 'Wymagany systemd lub OpenRC'
        if [ "$source_build" = 1 ]; then
            case "$DISTRO/$ARCH/$INIT_SYS" in
                debian/amd64/systemd|ubuntu/amd64/systemd) ;;
                *) die 'Source build requires Debian or Ubuntu amd64 with systemd. For local assets use scripts/install.sh.' \
                    'Kompilacja wymaga Debiana lub Ubuntu amd64 z systemd. Dla gotowych plików użyj scripts/install.sh.' ;;
            esac
        fi
    fi
    REPO=${MIST_REPO:-nekusek/mist-project}
    BASE="https://github.com/$REPO/releases/latest/download"
    # Minimal hosts may need the networking utilities before we can ask about interfaces.
    if ! command -v ip >/dev/null || ! command -v ss >/dev/null; then
        [ "$action" != --plan ] || die 'Install iproute2 first' 'Najpierw zainstaluj iproute2'
        confirm 'Network tools missing. Install runtime dependencies first?' 'Brakuje narzędzi sieciowych. Zainstalować teraz zależności serwera?'
        packages
        prepared=1
    else
        prepared=0
    fi
    configure
    summary
    if [ "$action" = --plan ]; then
        msg 'Preview only. Nothing installed.' 'Tylko podgląd. Niczego nie zainstalowano.'
        return 0
    fi
    confirm 'Install and start Mist?' 'Zainstalować i uruchomić Mist?'
    umask 077
    TMP_DIR=$(mktemp -d)
    build_container='' tty_state='' log=''
    trap cleanup EXIT
    trap 'exit 1' HUP INT TERM
    credentials
    log=$(mktemp /var/log/mist-install.XXXXXX)
    summary >"$log"
    mkfifo "$TMP_DIR/events"
    tee -a "$log" <"$TMP_DIR/events" &
    exec >"$TMP_DIR/events" 2>&1
    step "Installing dependencies. Log $log" "Instalowanie zależności. Dziennik $log"
    if [ "$prepared" = 0 ]; then (umask 022; packages); fi
    [ -x /usr/sbin/dnsmasq ] || die 'Expected /usr/sbin/dnsmasq' 'Brak /usr/sbin/dnsmasq'
    if [ "$source_build" = 1 ]; then
        (umask 022; source_packages)
        build_checkout
    elif [ "$lab_build" = 1 ]; then
        download_lab
    fi
    stage
    install_files
    services
}

if [ "${MIST_INSTALL_LIBRARY:-0}" != 1 ]; then main "$@" </dev/null; fi
