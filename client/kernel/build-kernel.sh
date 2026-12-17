#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out}"
BUILD_DIR="${SCRIPT_DIR}/build"
JOBS="${JOBS:-$(nproc)}"

mkdir -p "${OUT_DIR}/tftp" "${OUT_DIR}/modules" "${BUILD_DIR}"

if [ -z "${KERNEL_VERSION:-}" ]; then
    KERNEL_VERSION="$(curl -fsSL https://www.kernel.org/releases.json | jq -r '[.releases[] | select(.version | startswith("6.12."))][0].version')"
fi

if [ -z "${KERNEL_VERSION}" ] || [ "${KERNEL_VERSION}" = "null" ]; then
    echo "Failed to resolve Linux 6.12 LTS version" >&2
    exit 1
fi

MAJOR_SERIES="${KERNEL_VERSION%%.*}.x"
TARBALL="linux-${KERNEL_VERSION}.tar.xz"
URL="https://cdn.kernel.org/pub/linux/kernel/v${MAJOR_SERIES}/${TARBALL}"

cd "${BUILD_DIR}"
if [ ! -f "${TARBALL}" ]; then
    curl -fL --retry 3 -o "${TARBALL}" "${URL}"
fi
if [ ! -d "linux-${KERNEL_VERSION}" ]; then
    tar -xf "${TARBALL}"
fi

cd "linux-${KERNEL_VERSION}"
make ARCH=x86_64 x86_64_defconfig
./scripts/kconfig/merge_config.sh -m .config "${SCRIPT_DIR}/config-6.12-x86_64"
make ARCH=x86_64 olddefconfig

make -j"${JOBS}" ARCH=x86_64 bzImage modules
rm -rf "${OUT_DIR}/modules"
mkdir -p "${OUT_DIR}/modules"
make ARCH=x86_64 INSTALL_MOD_PATH="${OUT_DIR}/modules" modules_install

cp arch/x86/boot/bzImage "${OUT_DIR}/tftp/vmlinuz-mist"
echo "${KERNEL_VERSION}" > "${OUT_DIR}/kernel-version.txt"

echo "Built kernel ${KERNEL_VERSION} -> ${OUT_DIR}/tftp/vmlinuz-mist"
