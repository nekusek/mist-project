#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out/tftp}"
BUILD_DIR="${SCRIPT_DIR}/build"
JOBS="${JOBS:-$(nproc)}"

mkdir -p "${OUT_DIR}" "${BUILD_DIR}"

if [ ! -d "${BUILD_DIR}/ipxe" ]; then
    git init "${BUILD_DIR}/ipxe"
    git -C "${BUILD_DIR}/ipxe" remote add origin https://github.com/ipxe/ipxe.git
fi

IPXE_REF="${IPXE_REF:-486841fd375ae5c00b1afab2c68fec7b99a22709}"
if ! git -C "${BUILD_DIR}/ipxe" cat-file -e "${IPXE_REF}^{commit}" 2>/dev/null; then
    git -C "${BUILD_DIR}/ipxe" fetch --depth=1 origin "$IPXE_REF"
fi
git -C "${BUILD_DIR}/ipxe" checkout --detach "$IPXE_REF"
export SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-1704067200}"

cd "${BUILD_DIR}/ipxe/src"

cat > config/local/general.h <<'EOF'
#define DOWNLOAD_PROTO_HTTP
#define DOWNLOAD_PROTO_HTTPS
#define IMAGE_SCRIPT
#define PARAM_CMD
#define IMAGE_PNG
#define NET_PROTO_IPV4
#define CONSOLE_CMD
#define PCI_CMD
#define PING_CMD
#define NSLOOKUP_CMD
#define POWEROFF_CMD
#define REBOOT_CMD
EOF

cat > config/local/console.h <<'EOF'
#define CONSOLE_FRAMEBUFFER
#define CONSOLE_VESAFB
EOF

# Keep native USB opt-in. Taking over a host controller can disrupt other USB devices.
if [[ "${1:-}" == "--usb-keyboard" ]]; then
    make -j"${JOBS}" bin-x86_64-efi/snponly--usbkbd.efi EMBED="${SCRIPT_DIR}/chain.ipxe"
    install -m 0644 bin-x86_64-efi/snponly--usbkbd.efi "${OUT_DIR}/snponly-usb.efi"
    echo "Built optional UEFI USB keyboard loader in ${OUT_DIR}"
    exit 0
fi

make -j"${JOBS}" bin-x86_64-efi/snponly.efi EMBED="${SCRIPT_DIR}/chain.ipxe"
make -j"${JOBS}" bin-x86_64-efi/ipxe.efi EMBED="${SCRIPT_DIR}/chain.ipxe"
make -j"${JOBS}" bin-x86_64-pcbios/undionly.kpxe EMBED="${SCRIPT_DIR}/chain.ipxe"

install -m 0644 bin-x86_64-efi/snponly.efi "${OUT_DIR}/snponly.efi"
install -m 0644 bin-x86_64-efi/ipxe.efi "${OUT_DIR}/ipxe.efi"
install -m 0644 bin-x86_64-pcbios/undionly.kpxe "${OUT_DIR}/undionly.kpxe"

echo "Built iPXE binaries in ${OUT_DIR}"
