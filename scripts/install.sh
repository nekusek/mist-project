#!/bin/sh
set -eu

REPO="${MIST_REPO:-nekusek/mist-project}"
GUM_VERSION="0.16.0"
GUM_BIN=""
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

if [ "$(id -u)" -ne 0 ]; then
    echo "Error: run this installer as root (e.g. curl -sSL ... | sudo sh)." >&2
    exit 1
fi

echo "Initializing Mist Project Installer..."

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

ARCH="$(detect_arch)"
DISTRO="$(detect_distro)"
INIT_SYS="$(detect_init)"
CURL_IP_FLAG=""
if ! curl -6fsS --max-time 3 -o /dev/null https://github.com 2>/dev/null; then
    CURL_IP_FLAG="-4"
fi

install_base_packages() {
    echo "Installing system packages for ${DISTRO}..."
    case "${DISTRO}" in
        debian|ubuntu)
            export DEBIAN_FRONTEND=noninteractive
            apt-get update -qq
            apt-get install -y -qq curl tar ca-certificates iproute2 jq dnsmasq udpcast
            ;;
        alpine)
            apk update -q
            apk add --no-cache curl tar ca-certificates iproute2 jq dnsmasq udpcast || \
                apk add --no-cache curl tar ca-certificates iproute2 jq dnsmasq
            ;;
        arch)
            pacman -Sy --noconfirm --needed curl tar ca-certificates iproute2 jq dnsmasq
            pacman -S --noconfirm --needed udpcast 2>/dev/null || true
            ;;
        rhel|rocky|almalinux|centos|fedora)
            dnf install -y -q curl tar ca-certificates iproute jq dnsmasq policycoreutils-python-utils
            dnf install -y -q udpcast 2>/dev/null || true
            ;;
        *)
            echo "Unsupported distro '${DISTRO}'. Please install curl, tar, jq, dnsmasq, and udpcast manually." >&2
            exit 1
            ;;
    esac
}

setup_gum() {
    if command -v gum >/dev/null 2>&1; then
        GUM_BIN="$(command -v gum)"
        return
    fi
    _gum_arch="x86_64"
    [ "${ARCH}" = "arm64" ] && _gum_arch="arm64"
    _gum_url="https://github.com/charmbracelet/gum/releases/download/v${GUM_VERSION}/gum_${GUM_VERSION}_Linux_${_gum_arch}.tar.gz"
    if curl ${CURL_IP_FLAG} -fsSL --connect-timeout 10 --retry 2 -o "${TMP_DIR}/gum.tar.gz" "${_gum_url}" 2>/dev/null; then
        tar -xzf "${TMP_DIR}/gum.tar.gz" -C "${TMP_DIR}"
        _gum_found="$(find "${TMP_DIR}" -name gum -type f | head -n1)"
        if [ -n "${_gum_found}" ]; then
            chmod +x "${_gum_found}"
            GUM_BIN="${_gum_found}"
        fi
    fi
}

ui_banner() {
    if [ -n "${GUM_BIN}" ]; then
        "${GUM_BIN}" style --border rounded --border-foreground 63 --padding "1 2" --margin "1 0" \
            "Mist Project Installer" \
            "OS: ${DISTRO} (${ARCH}) | Init: ${INIT_SYS}"
    else
        echo "========================================"
        echo "  Mist Project Installer (${DISTRO}/${ARCH}/${INIT_SYS})"
        echo "========================================"
    fi
}

ui_input() {
    _prompt="$1"
    _default_val="$2"
    _secret="${3:-false}"
    if [ -n "${GUM_BIN}" ]; then
        if [ "${_secret}" = "true" ]; then
            "${GUM_BIN}" input --password --prompt "${_prompt}: " --placeholder "${_default_val}" </dev/tty
        else
            "${GUM_BIN}" input --prompt "${_prompt}: " --value "${_default_val}" </dev/tty
        fi
    else
        printf "%s [%s]: " "${_prompt}" "${_default_val}" >&2
        if [ "${_secret}" = "true" ]; then
            stty -echo </dev/tty 2>/dev/null || true
            read -r _ans </dev/tty
            stty echo </dev/tty 2>/dev/null || true
            printf "\n" >&2
        else
            read -r _ans </dev/tty
        fi
        [ -n "${_ans}" ] && echo "${_ans}" || echo "${_default_val}"
    fi
}

ui_choose() {
    _choose_prompt="$1"
    shift
    if [ -n "${GUM_BIN}" ]; then
        "${GUM_BIN}" choose --header "${_choose_prompt}" "$@" </dev/tty
    else
        echo "${_choose_prompt}" >&2
        _idx_i=1
        for _opt in "$@"; do
            echo "  ${_idx_i}) ${_opt}" >&2
            _idx_i=$((_idx_i + 1))
        done
        printf "Choice [1]: " >&2
        read -r _choice_idx </dev/tty
        [ -z "${_choice_idx}" ] && _choice_idx=1
        _idx_i=1
        for _opt in "$@"; do
            if [ "${_idx_i}" = "${_choice_idx}" ]; then
                echo "${_opt}"
                return
            fi
            _idx_i=$((_idx_i + 1))
        done
        echo "$1"
    fi
}

ui_confirm() {
    _confirm_prompt="$1"
    if [ -n "${GUM_BIN}" ]; then
        "${GUM_BIN}" confirm "${_confirm_prompt}" </dev/tty
    else
        printf "%s [y/N]: " "${_confirm_prompt}" >&2
        read -r _yn </dev/tty
        case "${_yn}" in
            [yY]*) return 0 ;;
            *) return 1 ;;
        esac
    fi
}

verify_sha256() {
    _vfile="$1"
    _vname="$2"
    _vsumfile="$3"
    _vexpected="$(awk -v f="${_vname}" '$2 == f || $2 == "*"f {print tolower($1); exit}' "${_vsumfile}")"
    if [ -z "${_vexpected}" ]; then
        echo "Warning: checksum not found for ${_vname}" >&2
        return 0
    fi
    _vactual="$(sha256sum "${_vfile}" | awk '{print tolower($1)}')"
    if [ "${_vexpected}" != "${_vactual}" ]; then
        echo "Checksum mismatch for ${_vname}: expected ${_vexpected}, got ${_vactual}" >&2
        return 1
    fi
}

install_base_packages
setup_gum
ui_banner

DEFAULT_IFACE="$(ip -4 route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
[ -z "${DEFAULT_IFACE}" ] && DEFAULT_IFACE="$(ip -o link show | awk -F': ' '$2 != "lo" {sub(/@.*/, "", $2); print $2; exit}')"

IFACE_LIST="$(ip -o link show | awk -F': ' '$2 != "lo" {sub(/@.*/, "", $2); print $2}' | tr '\n' ' ')"
# shellcheck disable=SC2086
SELECTED_IFACE="$(ui_choose "Select primary network interface for PXE/Multicast:" ${IFACE_LIST})"
[ -z "${SELECTED_IFACE}" ] && SELECTED_IFACE="${DEFAULT_IFACE}"

DETECTED_IP="$(ip -4 -o addr show dev "${SELECTED_IFACE}" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1)"
SERVER_IP="$(ui_input "Server IP address" "${DETECTED_IP:-127.0.0.1}")"
HTTP_PORT="$(ui_input "Web UI & HTTP boot port" "80")"
IMAGES_DIR="$(ui_input "Images storage directory" "/var/lib/mist/images")"
TFTP_DIR="$(ui_input "TFTP boot files directory" "/var/lib/mist/tftp")"

PXE_MODE="$(ui_choose "DHCP / PXE mode:" "ProxyDHCP (recommended - safe with existing school DHCP)" "Skip dnsmasq configuration")"

ADMIN_USER="$(ui_input "Initial Web UI admin username" "admin")"
ADMIN_PASS=""
while [ "${#ADMIN_PASS}" -lt 6 ]; do
    ADMIN_PASS="$(ui_input "Admin password (min 6 chars)" "password" "true")"
done

AUTO_UPDATE="no"
if ui_confirm "Enable automatic daily update checks from GitHub Releases?"; then
    AUTO_UPDATE="yes"
fi

download_file() {
    _dl_url="$1"
    _dl_out="$2"
    _dl_label="$3"
    echo "-> Downloading ${_dl_label}..."
    curl ${CURL_IP_FLAG} -fL --progress-bar --connect-timeout 15 --speed-time 15 --speed-limit 1024 --retry 2 -o "${_dl_out}" "${_dl_url}"
}

echo ""
echo "[1/5] Downloading release checksums and server binary from github.com/${REPO}..."
RELEASE_BASE="https://github.com/${REPO}/releases/latest/download"
SUM_FILE="${TMP_DIR}/checksums.txt"
download_file "${RELEASE_BASE}/checksums.txt" "${SUM_FILE}" "checksums.txt"

BIN_ASSET="mist-server-linux-${ARCH}"
download_file "${RELEASE_BASE}/${BIN_ASSET}" "${TMP_DIR}/${BIN_ASSET}" "${BIN_ASSET}"
verify_sha256 "${TMP_DIR}/${BIN_ASSET}" "${BIN_ASSET}" "${SUM_FILE}"
install -m 0755 "${TMP_DIR}/${BIN_ASSET}" /usr/local/bin/mist

if ! command -v udp-sender >/dev/null 2>&1; then
    UDP_ASSET="udp-sender-linux-${ARCH}"
    if download_file "${RELEASE_BASE}/${UDP_ASSET}" "${TMP_DIR}/${UDP_ASSET}" "${UDP_ASSET}" 2>/dev/null; then
        verify_sha256 "${TMP_DIR}/${UDP_ASSET}" "${UDP_ASSET}" "${SUM_FILE}"
        install -m 0755 "${TMP_DIR}/${UDP_ASSET}" /usr/local/bin/udp-sender
    else
        echo "Warning: udp-sender not installed and fallback asset unavailable." >&2
    fi
fi

echo ""
echo "[2/5] Downloading iPXE, Linux 6.12 LTS kernel, and initramfs..."
mkdir -p /etc/mist "${IMAGES_DIR}" "${TFTP_DIR}"
for artifact in snponly.efi ipxe.efi undionly.kpxe vmlinuz-mist initramfs-mist.cpio.zst; do
    download_file "${RELEASE_BASE}/${artifact}" "${TMP_DIR}/${artifact}" "${artifact}"
    verify_sha256 "${TMP_DIR}/${artifact}" "${artifact}" "${SUM_FILE}"
    install -m 0644 "${TMP_DIR}/${artifact}" "${TFTP_DIR}/${artifact}"
done

echo ""
echo "[3/5] Writing configuration and creating admin user..."

if [ ! -f /etc/mist/config.json ]; then
    if [ "${HTTP_PORT}" = "80" ]; then
        PUBLIC_URL_VAL="http://${SERVER_IP}"
    else
        PUBLIC_URL_VAL="http://${SERVER_IP}:${HTTP_PORT}"
    fi
    cat > /etc/mist/config.json <<EOF
{
  "listen_addr": ":${HTTP_PORT}",
  "public_url": "${PUBLIC_URL_VAL}",
  "data_dir": "/var/lib/mist",
  "images_dir": "${IMAGES_DIR}",
  "tftp_dir": "${TFTP_DIR}",
  "db_path": "/var/lib/mist/mist.db",
  "mcast_interface": "${SELECTED_IFACE}",
  "mcast_base_port": 9000,
  "github_repo": "${REPO}"
}
EOF
    chmod 0600 /etc/mist/config.json
fi

/usr/local/bin/mist -config /etc/mist/config.json reset-password "${ADMIN_USER}" "${ADMIN_PASS}"

if [ "${PXE_MODE}" != "Skip dnsmasq configuration" ]; then
    echo ""
    echo "[4/5] Configuring dnsmasq ProxyDHCP & TFTP..."
    mkdir -p /etc/dnsmasq.d
    cat > /etc/dnsmasq.d/mist-proxydhcp.conf <<EOF
port=0
interface=${SELECTED_IFACE}
bind-interfaces

dhcp-range=${SERVER_IP},proxy
log-dhcp

enable-tftp
tftp-root=${TFTP_DIR}

dhcp-match=set:efi-x86_64,option:client-arch,7
dhcp-match=set:efi-x86_64,option:client-arch,9
dhcp-match=set:bios,option:client-arch,0

pxe-service=tag:efi-x86_64,X86-64_EFI,"Mist Project UEFI (snponly)",snponly.efi
pxe-service=tag:bios,x86PC,"Mist Project Legacy BIOS (undionly)",undionly.kpxe

dhcp-boot=tag:efi-x86_64,snponly.efi,${SERVER_IP}
dhcp-boot=tag:bios,undionly.kpxe,${SERVER_IP}
EOF
    if [ -f /etc/dnsmasq.conf ] && ! grep -qE '^[[:space:]]*conf-dir=/etc/dnsmasq\.d' /etc/dnsmasq.conf; then
        echo "conf-dir=/etc/dnsmasq.d,*.conf" >> /etc/dnsmasq.conf
    fi
fi

echo ""
echo "[5/5] Enabling services and firewall rules..."
if [ "${INIT_SYS}" = "systemd" ]; then
    cat > /etc/systemd/system/mist.service <<'EOF'
[Unit]
Description=Mist Project PXE Imaging & Multicast Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/mist -config /etc/mist/config.json serve
Restart=always
RestartSec=5
LimitNOFILE=65536
AmbientCapabilities=CAP_NET_BIND_SERVICE CAP_NET_RAW

[Install]
WantedBy=multi-user.target
EOF

    if [ "${AUTO_UPDATE}" = "yes" ]; then
        cat > /etc/systemd/system/mist-update.service <<'EOF'
[Unit]
Description=Mist Project Auto-Updater
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/mist -config /etc/mist/config.json update
EOF
        cat > /etc/systemd/system/mist-update.timer <<'EOF'
[Unit]
Description=Daily Mist Project Update Check

[Timer]
OnCalendar=daily
RandomizedDelaySec=1800
Persistent=true

[Install]
WantedBy=timers.target
EOF
        systemctl daemon-reload
        systemctl enable --now mist-update.timer
    else
        systemctl daemon-reload
    fi

    systemctl enable --now mist
    [ "${PXE_MODE}" != "Skip dnsmasq configuration" ] && systemctl enable --now dnsmasq && systemctl restart dnsmasq
elif [ "${INIT_SYS}" = "openrc" ]; then
    cat > /etc/init.d/mist <<'EOF'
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
    chmod +x /etc/init.d/mist
    rc-update add mist default
    rc-service mist restart

    if [ "${PXE_MODE}" != "Skip dnsmasq configuration" ]; then
        rc-update add dnsmasq default
        rc-service dnsmasq restart
    fi

    if [ "${AUTO_UPDATE}" = "yes" ]; then
        mkdir -p /etc/periodic/daily
        cat > /etc/periodic/daily/mist-update <<'EOF'
#!/bin/sh
/usr/local/bin/mist -config /etc/mist/config.json update >/var/log/mist-update.log 2>&1
EOF
        chmod +x /etc/periodic/daily/mist-update
    fi
fi

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow "${HTTP_PORT}/tcp" >/dev/null
    ufw allow 67/udp >/dev/null
    ufw allow 69/udp >/dev/null
    ufw allow 4011/udp >/dev/null
    ufw allow 9000:9100/udp >/dev/null
elif command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld; then
    firewall-cmd --permanent --add-port="${HTTP_PORT}/tcp" >/dev/null
    firewall-cmd --permanent --add-service=dhcp >/dev/null
    firewall-cmd --permanent --add-service=tftp >/dev/null
    firewall-cmd --permanent --add-port=4011/udp >/dev/null
    firewall-cmd --permanent --add-port=9000-9100/udp >/dev/null
    firewall-cmd --reload >/dev/null
fi

if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce)" != "Disabled" ]; then
    semanage fcontext -a -t tftpdir_t "${TFTP_DIR}(/.*)?" 2>/dev/null || true
    restorecon -Rv "${TFTP_DIR}" >/dev/null 2>&1 || true
    setsebool -P tftp_home_dir 1 2>/dev/null || true
fi

if [ -n "${GUM_BIN}" ]; then
    "${GUM_BIN}" style --border rounded --border-foreground 42 --padding "1 2" --margin "1 0" \
        "Mist Project Installed Successfully!" \
        "Web UI:      http://${SERVER_IP}:${HTTP_PORT}" \
        "Admin User:  ${ADMIN_USER}" \
        "Interface:   ${SELECTED_IFACE} (${PXE_MODE})" \
        "Images Dir:  ${IMAGES_DIR}" \
        "TFTP Dir:    ${TFTP_DIR}"
else
    echo ""
    echo "========================================"
    echo "Mist Project Installed Successfully!"
    echo "Web UI:      http://${SERVER_IP}:${HTTP_PORT}"
    echo "Admin User:  ${ADMIN_USER}"
    echo "Interface:   ${SELECTED_IFACE}"
    echo "Images Dir:  ${IMAGES_DIR}"
    echo "TFTP Dir:    ${TFTP_DIR}"
    echo "========================================"
fi
