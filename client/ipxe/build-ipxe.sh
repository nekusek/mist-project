#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out/tftp}"
BUILD_DIR="${SCRIPT_DIR}/build"
JOBS="${JOBS:-$(nproc)}"

mkdir -p "${OUT_DIR}" "${BUILD_DIR}"

if [ ! -d "${BUILD_DIR}/ipxe" ]; then
    git clone --depth=1 https://github.com/ipxe/ipxe.git "${BUILD_DIR}/ipxe"
fi

cd "${BUILD_DIR}/ipxe/src"

cat > config/local/general.h <<'EOF'
#define DOWNLOAD_PROTO_HTTP
#define DOWNLOAD_PROTO_HTTPS
#define IMAGE_EFI
#define IMAGE_SCRIPT
#define NET_PROTO_IPV4
#define PING_CMD
#define NSLOOKUP_CMD
#define POWEROFF_CMD
#define REBOOT_CMD
EOF

make -j"${JOBS}" bin-x86_64-efi/snponly.efi EMBED="${SCRIPT_DIR}/chain.ipxe"
make -j"${JOBS}" bin-x86_64-efi/ipxe.efi EMBED="${SCRIPT_DIR}/chain.ipxe"
make -j"${JOBS}" bin-x86_64-pcbios/undionly.kpxe EMBED="${SCRIPT_DIR}/chain.ipxe"

cp bin-x86_64-efi/snponly.efi "${OUT_DIR}/snponly.efi"
cp bin-x86_64-efi/ipxe.efi "${OUT_DIR}/ipxe.efi"
cp bin-x86_64-pcbios/undionly.kpxe "${OUT_DIR}/undionly.kpxe"

echo "Built iPXE binaries in ${OUT_DIR}"
