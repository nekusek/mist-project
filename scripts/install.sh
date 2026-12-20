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
                *debian*|*ubuntu*) echo "debian" ;;
                *rhel*|*fedora*|*centos*) echo "rhel" ;;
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

# Colour only interactive terminals. Keep logs, pipes and NO_COLOR output plain.
palette() {
    accent='' success='' warn='' strong='' plain='' dim='' animate=0
    if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ] && [ "$BATCH" = 0 ]; then
        [ "${MIST_PROGRESS:-auto}" = plain ] || animate=1
        if [ -z "${NO_COLOR+x}" ]; then
            accent=$(printf '\033[1;36m')
            success=$(printf '\033[1;32m')
            warn=$(printf '\033[1;33m')
            strong=$(printf '\033[1m')
            dim=$(printf '\033[2m')
            plain=$(printf '\033[0m')
        fi
    fi
}

die() { printf '%s%s%s\n' "${warn:-}" "$(msg "Installation stopped. $1" "Instalacja zatrzymana. ${2:-$1}")" "${plain:-}" >&2; exit 1; }

section() {
    printf '\n%s  %s  %s%s%s\n' "${accent:-}" "$1" "${strong:-}" "$(msg "$2" "$3")" "${plain:-}"
}

step() {
    current=$(( ${current:-0} + 1 ))
    done_width=$((current*16/${total:-5}))
    bar=$(printf '%*s' "$done_width" '' | tr ' ' '=')
    rest=$(printf '%*s' "$((16-done_width))" '' | tr ' ' '.')
    section "[$current/${total:-5}] $bar$rest" "$1" "$2"
}

welcome() {
    palette
    printf '%s' "$accent"
    cat <<'LOGO'

          /\  /\      __  __  ___  ____  _____
         /  \/  \    |  \/  ||_ _|/ ___||_   _|
        /  /\ /\ \   | |\/| | | | \___ \  | |
       /  /  V  \ \  | |  | | | |  ___) | | |
      /__/       \_\ |_|  |_||___||____/  |_|

LOGO
    printf '%s' "$plain"
    if [ "$BATCH" = 0 ] && [ -z "${MIST_LANG:-}" ]; then
        while :; do
            lang=$(prompt '1  Polski    2  English' 1)
            case "$lang" in 1|pl) MIST_LANG=pl; break;; 2|en) MIST_LANG=en; break;; esac
        done
    fi
    case "${MIST_LANG:-en}" in pl|en) ;; *) die 'MIST_LANG = pl / en';; esac
    printf '  %s%s%s\n' "$dim" "$(msg 'Enter accepts the value in brackets.' 'Enter zatwierdza wartość w nawiasach.')" "$plain"
}

family() {
    case "$1" in
        debian|ubuntu|linuxmint|pop|apt|1) echo debian ;;
        rhel|rocky|almalinux|centos|fedora|dnf|2) echo rhel ;;
        arch|pacman|3) echo arch ;;
        alpine|apk|4) echo alpine ;;
        *) echo unknown ;;
    esac
}

choose_system() {
    section 01 'Operating system' 'System operacyjny'
    detected_os=$DISTRO
    suggested=$(family "$detected_os")
    printf '  %s   %s / %s / %s\n' "$(msg Detected Wykryto)" "$detected_os" "$ARCH" "$INIT_SYS"
    printf '  1  Debian / Ubuntu      apt       2  RHEL / Fedora     dnf\n  3  Arch Linux           pacman    4  Alpine Linux       apk\n'
    selected=$(ask 'System family' 'Rodzina systemu' "${MIST_DISTRO:-$suggested}")
    DISTRO=$(family "$selected")
    case "$DISTRO" in
        debian) manager=apt-get; os_name='Debian / Ubuntu' ;;
        rhel) manager=dnf; os_name='RHEL / Fedora' ;;
        arch) manager=pacman; os_name='Arch Linux' ;;
        alpine) manager=apk; os_name='Alpine Linux' ;;
        *) die 'Choose 1–4.' 'Wybierz 1–4.' ;;
    esac
    if [ "$action" = install ]; then
        command -v "$manager" >/dev/null || die "Missing $manager. Check the system family." "Brak $manager. Sprawdź rodzinę systemu."
        if [ "$suggested" != unknown ] && [ "$DISTRO" != "$suggested" ]; then
            die "Use the $suggested family for $detected_os." "Dla $detected_os wybierz rodzinę $suggested."
        fi
    fi
    printf '  %s+%s %s  ·  %s\n' "$success" "$plain" "$os_name" "$manager"
}

# Status uses a separate TTY. Leave the package manager's output in the log.
busy() {
    printf '  %s+%s  %s\n' "${accent:-}" "${plain:-}" "$*"
    if [ "${animate:-0}" != 1 ] || [ -z "${log:-}" ]; then "$@"; return; fi
    progress_file="$TMP_DIR/package-output"
    : >"$progress_file"
    "$@" >"$progress_file" 2>&1 &
    package_pid=$!
    frames=0
    width=$(stty size </dev/tty 2>/dev/null | awk '{print $2}') || width=0
    [ "${width:-0}" -ge 28 ] || width=80
    while kill -0 "$package_pid" 2>/dev/null; do
        case $((frames % 4)) in 0) frame='|' ;; 1) frame='/' ;; 2) frame='-' ;; *) frame='\' ;; esac
        detail=$(tail -n 1 "$progress_file" | tr -cd '[:print:]' | cut -c "1-$((width-12))")
        printf '\r\033[K  %s%s%s  %s' "$accent" "$frame" "$plain" "${detail:-$1}" >/dev/tty
        frames=$((frames+1))
        sleep 0.2
    done
    rc=0
    wait "$package_pid" || rc=$?
    package_pid=''
    printf '\r\033[K' >/dev/tty
    cat "$progress_file" >>"$log"
    if [ "$rc" != 0 ]; then tail -n 15 "$progress_file"; return "$rc"; fi
    printf '  %sOK%s  %s\n' "$success" "$plain" "$1"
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
            busy apt-get -o Acquire::Retries=2 update
            busy apt-get -o Acquire::Retries=2 install -y curl ca-certificates iproute2 jq dnsmasq-base udpcast
            ;;
        alpine)
            busy apk add --no-cache coreutils curl ca-certificates iproute2 jq dnsmasq
            busy apk add --no-cache udpcast || msg 'Check the Alpine community repository for udpcast' 'Sprawdź pakiet udpcast w Alpine community'
            ;;
        arch)
            busy pacman -S --noconfirm --needed curl ca-certificates iproute2 jq dnsmasq
            busy pacman -S --noconfirm --needed udpcast || msg 'Check package availability for udpcast' 'Sprawdź dostępność udpcast'
            ;;
        rhel|rocky|almalinux|centos|fedora)
            busy dnf install -y curl ca-certificates iproute jq dnsmasq
            busy dnf install -y udpcast || msg 'Check package availability for udpcast' 'Sprawdź dostępność udpcast'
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
        if [ -n "$2" ]; then printf '%s%s%s [%s%s%s] ' "${strong:-}" "$1" "${plain:-}" "${accent:-}" "$2" "${plain:-}" >/dev/tty
        else printf '%s%s%s ' "${strong:-}" "$1" "${plain:-}" >/dev/tty; fi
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

check_static() {
    awk -v ip="$ip4" -v prefix="$prefix" -v gw="$server_gateway" -v ns="$server_dns" '
        function addr(s,a,i,n) {
            if (split(s,a,".")!=4) exit 1
            for (i=1;i<=4;i++) {
                if (a[i] !~ /^(0|[1-9][0-9]*)$/ || a[i]>255) exit 1
                n=n*256+a[i]
            }
            if (a[1]==0 || a[1]==127 || a[1]>=224 || (a[1]==169 && a[2]==254)) exit 1
            return n
        }
        BEGIN {
            if (prefix !~ /^[1-9][0-9]?$/ || prefix>30) exit 1
            a=addr(ip); g=addr(gw); d=addr(ns)
            size=2^(32-prefix); lo=int(a/size)*size; hi=lo+size-1
            if (a==lo || a==hi || g<=lo || g>=hi || a==g || d==lo || d==hi) exit 1
        }' || die 'Check IPv4, prefix (1–30), gateway and DNS.' 'Sprawdź IPv4, prefiks (1–30), bramę i DNS.'
}

server_address() {
    current_cidr=$(ip -4 -o addr show dev "$iface" | awk 'NR==1 {print $4}')
    detected=${current_cidr%/*}
    default_gw=$(ip -4 route show default | awk -v nic="$iface" '$1=="default" && $2=="via" && $5==nic {print $3; exit}')
    resolver=$(awk '$1=="nameserver" && $2~/^[0-9.]+$/ && $2!~/^127\./ {print $2; exit}' /etc/resolv.conf 2>/dev/null || :)
    printf '  %s  %s   %s  %s   DNS  %s\n' "$iface" "$current_cidr" "$(msg Gateway Brama)" "${default_gw:--}" "${resolver:--}"
    msg '  1  Keep current configuration     2  Set a static IPv4' \
        '  1  Zachowaj obecną konfigurację   2  Ustaw statyczny IPv4'
    address_mode=$(ask 'Server network' 'Sieć serwera' "${MIST_ADDRESS_MODE:-1}")
    case "$address_mode" in
        keep|1)
            address_mode=keep
            ip4=${MIST_SERVER_IP:-$detected}
            cidr=$(ip -4 -o addr show dev "$iface" | awk -v ip="$ip4" '{split($4,a,"/"); if (ip==a[1]) print $4}')
            [ -n "$cidr" ] || die "IP mismatch on $iface" "Adres nie należy do $iface"
            server_gateway=$default_gw server_dns=$resolver
            ;;
        static|2)
            address_mode=static
            msg '  Use a local console. Changing the network can disconnect SSH.' \
                '  Użyj konsoli lokalnej. Zmiana sieci może rozłączyć SSH.'
            ip4=$(ask 'Server IPv4' 'IPv4 serwera' "${MIST_SERVER_IP:-$detected}")
            prefix=$(ask 'Network prefix' 'Prefiks sieci' "${MIST_SERVER_PREFIX:-${current_cidr#*/}}")
            server_gateway=$(ask 'Server gateway' 'Brama serwera' "${MIST_SERVER_GATEWAY:-$default_gw}")
            server_dns=$(ask 'Server DNS' 'DNS serwera' "${MIST_SERVER_DNS:-$resolver}")
            case "$ip4$prefix$server_gateway$server_dns" in *[!0-9.]*) die 'Invalid IPv4' 'Nieprawidłowy IPv4';; esac
            check_static
            cidr="$ip4/$prefix"
            if [ "${action:-}" = install ]; then
                [ -z "${SSH_CONNECTION:-}${SSH_TTY:-}${SSH_CLIENT:-}" ] ||
                    die 'Change the address from a local console.' 'Ustaw adres z konsoli lokalnej.'
                if [ "$BATCH" = 1 ] && [ "${MIST_CONFIRM_NETWORK:-}" != "$cidr" ]; then
                    die "Set MIST_CONFIRM_NETWORK=$cidr" "Ustaw MIST_CONFIRM_NETWORK=$cidr"
                fi
                network_backend
            fi
            ;;
        *) die 'Choose 1 or 2.' 'Wybierz 1 lub 2.' ;;
    esac
}

# Change only a simple single-address profile on the chosen interface.
network_backend() {
    [ "$(ip -4 -o addr show dev "$iface" | wc -l)" -eq 1 ] ||
        die 'Multiple addresses. Configure the interface manually.' 'Wiele adresów. Skonfiguruj interfejs ręcznie.'
    if [ "$BATCH" = 0 ]; then
        command -v timeout >/dev/null || die 'Install coreutils first.' 'Najpierw zainstaluj coreutils.'
    fi
    if command -v nmcli >/dev/null && old_uuid=$(nmcli -g GENERAL.CON-UUID device show "$iface" 2>/dev/null) &&
        printf '%s\n' "$old_uuid" | grep -Eq '^[0-9a-fA-F-]{36}$'; then
        backend=NetworkManager
    elif command -v netplan >/dev/null && [ "$(netplan get "ethernets.$iface.dhcp4" 2>/dev/null)" = true ]; then
        backend=Netplan
        target=/etc/netplan/99-mist-"$iface".yaml
        case "$iface" in *.*) die 'Complex Netplan profile' 'Złożony profil Netplan';; esac
        [ ! -e "$target" ] && [ ! -L "$target" ] || die "Check $target" "Sprawdź $target"
        if netplan get "ethernets.$iface" | grep -Eq 'addresses:|routes:|gateway4:|nameservers:|routing-policy:'; then
            die 'Custom Netplan routes or addresses. Configure manually.' 'Własne trasy lub adresy Netplan. Skonfiguruj sieć ręcznie.'
        fi
    elif command -v ifup >/dev/null && command -v ifdown >/dev/null; then
        backend=ifupdown
        target=''
        for f in /etc/network/interfaces /etc/network/interfaces.d/*; do
            [ -f "$f" ] || continue
            if awk -v dev="$iface" '$1=="iface" && $2==dev && $3=="inet"{found=1} END{exit !found}' "$f"; then
                [ -z "$target" ] && [ ! -L "$f" ] || die "Check $f" "Sprawdź $f"
                target=$f
            fi
        done
        [ -n "$target" ] || die "No IPv4 profile for $iface" "Brak profilu IPv4 dla $iface"
        if [ -L /etc/resolv.conf ] && ! command -v resolvconf >/dev/null; then
            die 'Configure managed DNS manually.' 'Skonfiguruj zarządzany DNS ręcznie.'
        fi
    else
        die 'Use NetworkManager, ifupdown or a simple DHCP Netplan profile, or configure manually.' \
            'Użyj NetworkManager, ifupdown lub prostego profilu DHCP Netplan albo skonfiguruj sieć ręcznie.'
    fi
}

rewrite_interfaces() {
    awk -v nic="$iface" -v ip="$cidr" -v gw="$server_gateway" -v ns="$server_dns" '
        /^[[:space:]]*(#|$)/ { print; next }
        $1 ~ /^(iface|auto|allow-.*|source|source-directory|mapping)$/ { inside=0 }
        $1=="iface" && $2==nic && $3=="inet" {
            if (++found!=1 || ($4!="dhcp" && $4!="static") || NF>4) exit 1
            inside=1
            print "iface " nic " inet static"
            print "    address " ip
            print "    gateway " gw
            print "    dns-nameservers " ns
            next
        }
        inside && $1 ~ /^(address|netmask|gateway|broadcast|network|dns-nameservers)$/ {next}
        inside && $1 !~ /^(dns-search|mtu|metric)$/ {exit 1}
        {print}
        END {if(found!=1) exit 1}' "$1"
}

rollback_network() {
    msg "Restoring network settings from $backup" "Przywracanie sieci z $backup" >&2
    case "$backend" in
        NetworkManager)
            nmcli connection up uuid "$old_uuid" ifname "$iface" || :
            nmcli connection delete id "$new_profile" || : ;;
        Netplan) rm -f "$target"; netplan apply ;;
        ifupdown)
            ifdown "$iface" || :
            cp -p "$backup/interfaces" "$target"
            ifup "$iface" || :
            if [ -f "$backup/resolv.conf" ]; then cat "$backup/resolv.conf" >/etc/resolv.conf; fi ;;
    esac
}

apply_network() (
    set -e
    mkdir -p /var/backups
    backup=$(mktemp -d /var/backups/mist-network.XXXXXXXX)
    msg "  Network backup  $backup" "  Kopia sieci  $backup"
    armed=0
    trap 'if [ "$armed" = 1 ]; then set +e; rollback_network; fi' EXIT
    trap 'exit 1' HUP INT TERM
    case "$backend" in
        NetworkManager)
            new_profile="mist-$iface-${backup##*.}"
            printf '%s\n' "$old_uuid" >"$backup/original-uuid"
            nmcli connection clone uuid "$old_uuid" "$new_profile"
            armed=1
            nmcli connection modify id "$new_profile" ipv4.method manual ipv4.addresses "$cidr" \
                ipv4.gateway "$server_gateway" ipv4.dns "$server_dns" ipv4.ignore-auto-dns yes \
                connection.autoconnect yes connection.autoconnect-priority 999
            nmcli connection up id "$new_profile" ifname "$iface" ;;
        Netplan)
            cp -a /etc/netplan "$backup/"
            (set -C; printf 'network:\n  version: 2\n  ethernets:\n    "%s":\n      dhcp4: false\n      addresses: [%s]\n      routes:\n        - to: default\n          via: %s\n      nameservers:\n        addresses: [%s]\n' \
                "$iface" "$cidr" "$server_gateway" "$server_dns" >"$target")
            armed=1
            netplan generate
            netplan apply ;;
        ifupdown)
            cp -p "$target" "$backup/interfaces"
            rewrite_interfaces "$target" >"$backup/new" ||
                die 'Custom interface configuration. Configure manually.' 'Niestandardowy profil. Skonfiguruj sieć ręcznie.'
            if ! command -v resolvconf >/dev/null; then cp -p /etc/resolv.conf "$backup/"; fi
            armed=1
            ifdown "$iface"
            cat "$backup/new" >"$target"
            ifup "$iface"
            if [ -f "$backup/resolv.conf" ]; then
                awk -v ns="$server_dns" 'BEGIN{print "nameserver " ns} $1!="nameserver"' "$backup/resolv.conf" >/etc/resolv.conf
            fi ;;
    esac
    ip -4 -o addr show dev "$iface" | awk -v ip="$cidr" '$4==ip{ok=1} END{exit !ok}' ||
        die 'IPv4 did not activate.' 'Nie udało się aktywować IPv4.'
    ip -4 route show default | awk -v nic="$iface" -v gw="$server_gateway" '$3==gw && $5==nic{ok=1} END{exit !ok}' ||
        die 'Gateway did not activate.' 'Nie udało się ustawić bramy.'
    "$TMP_DIR/$server" -config "$TMP_DIR/config.json" network >"$TMP_DIR/pxe.conf"
    dnsmasq --test -C "$TMP_DIR/pxe.conf"
    if [ "$BATCH" = 0 ]; then
        msg "Keep $cidr on $iface? Automatic rollback in 90 s. (y/N)" \
            "Zachować $cidr na $iface? Automatyczne wycofanie za 90 s. (t/N)" >/dev/tty
        # GNU timeout otherwise moves the reader to a background process group
        # where reading /dev/tty triggers SIGTTIN. BusyBox stays in the foreground.
        set -- 90 sh -c 'IFS= read -r reply && printf "%s" "$reply"'
        if timeout --help 2>&1 | grep -q -- '--foreground'; then
            set -- --foreground "$@"
        fi
        answer=$(timeout "$@" </dev/tty) || {
            case $? in
                124|143) die 'Network confirmation timed out.' 'Minął czas na zatwierdzenie ustawień sieci.' ;;
                *) die 'Cannot read network confirmation.' 'Nie można odczytać potwierdzenia ustawień sieci.' ;;
            esac
        }
        case "$answer" in
            y|Y|yes|t|T|tak) ;;
            *) die 'Network change cancelled.' 'Anulowano zmianę sieci.' ;;
        esac
    fi
    armed=0
)


configure() {
    section 02 'Server and interfaces' 'Serwer i interfejsy'
    show_addresses
    profile=$(ask '1 Standard   2 Advanced' '1 Standardowa   2 Zaawansowana' "${MIST_PROFILE:-1}")
    case "$profile" in 1|2) ;; *) die 'Choose 1 or 2.' 'Wybierz 1 lub 2.';; esac
    def=$(ip -4 route show default | awk 'NR==1 {for(i=1;i<NF;i++) if($i=="dev") print $(i+1)}')
    iface=$(ask 'PXE interface' 'Interfejs PXE' "${MIST_PXE_IFACE:-$def}")
    multicast=$(ask 'Multicast interface' 'Interfejs multicastu' "${MIST_MCAST_IFACE:-$iface}")
    for nic in "$iface" "$multicast"; do
        case "$nic" in ''|lo|-*|*[!a-zA-Z0-9._-]*) die "Invalid interface $nic" "Nieprawidłowy interfejs $nic";; esac
        ip -4 -o addr show dev "$nic" | grep -q ' inet ' || die "$nic has no IPv4 address" "Brak IPv4 na $nic"
    done
    server_address
    section 03 'Web console and images' 'Panel i obrazy dysków'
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

    section 04 'Should Mist assign DHCP leases?' 'Czy Mist ma przydzielać adresy DHCP?'
    msg '  1  No    External DHCP, e.g. OPNsense, handles addresses and PXE' \
        '  1  Nie   Zewnętrzny DHCP, np. OPNsense, obsługuje adresy i PXE'
    msg '  2  No    External DHCP assigns addresses, Mist provides PXE (proxy)' \
        '  2  Nie   Zewnętrzny DHCP przydziela adresy, Mist obsługuje PXE (proxy)'
    msg '  3  Yes   Mist is the only DHCP server on an isolated VLAN' \
        '  3  Tak   Mist jako jedyny serwer DHCP w odizolowanym VLAN-ie'
    mode=$(ask 'DHCP mode' 'Tryb DHCP' "${MIST_PXE_MODE:-1}")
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
    admin=mist
    if [ -n "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then admin=${MIST_ADMIN_USER:-mist}; fi
    case "$admin" in ''|*[!a-zA-Z0-9._-]*) die 'Invalid username' 'Nieprawidłowy login';; esac
}

summary() {
    section 05 'Installation plan' 'Plan instalacji'
    printf '  %s------------------------------------------------------------%s\n' "${dim:-}" "${plain:-}"
    printf '  System       %s  (%s)\n  IPv4         %s  (%s)\n  %-12s %s\n  DNS          %s\n' \
        "$os_name" "$manager" "$cidr" "${backend:-$address_mode}" "$(msg Gateway Brama)" "${server_gateway:--}" "${server_dns:--}"
    if [ "$address_mode" = static ]; then
        msg "  Change       $current_cidr -> $cidr" "  Zmiana       $current_cidr -> $cidr"
    fi
    printf '  WWW          %s\n  PXE / TFTP   %s  (%s)\n  Multicast    %s  UDP %s-%s\n' \
        "$origin" "$iface" "$mode" "$multicast" "$mcast_port" "$mcast_last"
    case "$mode" in
        external) msg '  DHCP         External, e.g. OPNsense (Mist leases off)' '  DHCP         Zewnętrzny, np. OPNsense (Mist nie przydziela IP)' ;;
        proxy) msg '  DHCP         External, Mist handles PXE only' '  DHCP         Zewnętrzny, Mist obsługuje tylko PXE' ;;
    esac
    if [ "$mode" = dhcp ]; then
        printf '  DHCP         %s - %s\n  %-12s %s\n  DNS DHCP     %s\n' "$start" "$end" "$(msg "DHCP gateway" "Brama DHCP")" "${gateway:--}" "${dns:--}"
    fi
    printf '  %-12s %s\n  Admin        %s\n' "$(msg Images Obrazy)" "$images" "$admin"
    if [ -z "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        msg '  First sign-in requires a password change.' '  Pierwsze logowanie wymaga zmiany hasła.'
    fi
    msg '  Packages     curl, CA certificates, iproute2, jq, dnsmasq, udpcast' '  Pakiety      curl, certyfikaty CA, iproute2, jq, dnsmasq, udpcast'
    msg '  Services     mist, mist-pxe (dnsmasq)' '  Usługi       mist, mist-pxe (dnsmasq)'
    if [ "$source_build" = 1 ]; then
        msg "  Local build  Docker, cpio, zstd, kmod, iPXE, Linux, Alpine, React, Go ($jobs jobs)" \
            "  Kod lokalny  Docker, cpio, zstd, kmod, iPXE, Linux, Alpine, React, Go ($jobs zadań)"
        msg 'Docker may change host firewall rules. Allow several GB of free disk space.' \
            'Docker może zmienić reguły zapory hosta. Zapewnij kilka GB wolnego miejsca.'
    elif [ "$lab_build" = 1 ]; then
        msg "  Mist Lab     $LAB_TAG · 39 MiB · prebuilt server and PXE" \
            "  Mist Lab     $LAB_TAG · 39 MiB · gotowy serwer i pliki PXE"
    else
        msg "  Assets       ${MIST_ASSET_DIR:-$BASE}" "  Pliki        ${MIST_ASSET_DIR:-$BASE}"
    fi
    printf '  %s------------------------------------------------------------%s\n' "${dim:-}" "${plain:-}"
    printf '  %s!%s %s\n' "${warn:-}" "${plain:-}" "$(msg 'HTTP is unencrypted. Use a trusted lab network.' 'HTTP jest nieszyfrowany. Użyj zaufanej sieci testowej.')"
}

credentials() {
    if [ -z "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        [ "$BATCH" = 0 ] || die 'Set MIST_ADMIN_PASSWORD_FILE for batch installs' 'Ustaw MIST_ADMIN_PASSWORD_FILE'
        return
    fi
    password=$(cat "$MIST_ADMIN_PASSWORD_FILE")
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
    if [ -z "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        "$TMP_DIR/$server" supports-first-login >/dev/null 2>&1 ||
            die 'Use a current Mist server or provide MIST_ADMIN_PASSWORD_FILE.' 'Użyj aktualnego serwera Mist lub ustaw MIST_ADMIN_PASSWORD_FILE.'
    fi
    if [ "$address_mode" = static ]; then
        apply_network
        return
    fi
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
    if [ -n "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        printf '%s\n' "$password" | /usr/local/bin/mist -config /etc/mist/config.json reset-password "$admin" -
        unset password
    else
        first_code=$(/usr/local/bin/mist -config /etc/mist/config.json init-admin)
        msg "  One-time setup code  $first_code" "  Jednorazowy kod aktywacji  $first_code" >/dev/tty
    fi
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
    section "${success:-}OK" 'Installation complete' 'Instalacja zakończona'
    msg "Mist is ready at $origin" "Panel Mist jest dostępny pod adresem $origin"
    msg "Admin $admin | Images $images | PXE $iface ($mode) | Multicast $multicast" "Login $admin | Obrazy $images | PXE $iface ($mode) | Multicast $multicast"
    printf '  IPv4  %s   %s  %s   DNS  %s\n' "$cidr" "$(msg Gateway Brama)" "${server_gateway:--}" "${server_dns:--}"
    if [ -z "${MIST_ADMIN_PASSWORD_FILE:-}" ]; then
        printf '\n%s  mist / password%s\n' "$warn" "$plain" >/dev/tty
        msg "  One-time setup code  $first_code" "  Jednorazowy kod aktywacji  $first_code" >/dev/tty
        unset first_code
        msg '  Change this temporary password immediately.' '  Zmień hasło tymczasowe przy pierwszym logowaniu.' >/dev/tty
    fi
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
    if [ -n "${package_pid:-}" ]; then kill "$package_pid" 2>/dev/null || :; fi
    if [ -n "${build_container:-}" ]; then docker rm "$build_container" >/dev/null || :; fi
    if [ "$result" != 0 ] && [ -n "${log:-}" ]; then
        msg "Failed at step $current/$total. Log $log" "Błąd na etapie $current/$total. Dziennik $log" >&2
    fi
    if [ -n "${tee_pid:-}" ]; then
        exec 1>&3 2>&4 3>&- 4>&-
        wait "$tee_pid" || :
        if [ -n "${filter_pid:-}" ]; then wait "$filter_pid" || :; fi
    fi
    if [ -n "${TMP_DIR:-}" ]; then rm -rf "$TMP_DIR"; fi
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
    if [ "$action" = --check ]; then
        printf 'Mist Project  /  %s  /  %s  /  %s\n\n' "$DISTRO" "$ARCH" "$INIT_SYS"
        show_addresses
        return 0
    fi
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
    fi
    choose_system
    if [ "$action" = install ] && [ "$source_build" = 1 ]; then
        case "$DISTRO/$ARCH/$INIT_SYS" in
            debian/amd64/systemd) ;;
            *) die 'Source build requires Debian or Ubuntu amd64 with systemd. For local assets use scripts/install.sh.' \
                'Kompilacja wymaga Debiana lub Ubuntu amd64 z systemd. Dla gotowych plików użyj scripts/install.sh.' ;;
        esac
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
    if [ "$address_mode" = static ]; then
        confirm "Replace $current_cidr with $cidr and change gateway and DNS?" "Zmienić $current_cidr na $cidr oraz bramę i DNS?"
    fi
    confirm 'Install and start Mist?' 'Zainstalować i uruchomić Mist?'
    umask 077
    TMP_DIR=$(mktemp -d)
    build_container='' log=''
    trap cleanup EXIT
    trap 'exit 1' HUP INT TERM
    credentials
    log=$(mktemp /var/log/mist-install.XXXXXX)
    (accent='' plain='' strong='' dim='' warn=''; summary) >"$log"
    mkfifo "$TMP_DIR/events"
    exec 3>&1 4>&2
    filter_pid=''
    # Preserve the live transcript while keeping ANSI escapes out of the log.
    if [ -n "$accent" ]; then
        mkfifo "$TMP_DIR/plain"
        awk '{gsub(/\033\[[0-9;]*m/,""); print; fflush()}' <"$TMP_DIR/plain" >>"$log" &
        filter_pid=$!
        tee "$TMP_DIR/plain" <"$TMP_DIR/events" &
    else
        tee -a "$log" <"$TMP_DIR/events" &
    fi
    tee_pid=$!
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
