#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out}"
BUILD_DIR="${SCRIPT_DIR}/build"
JOBS="${JOBS:-$(nproc)}"

mkdir -p "${OUT_DIR}/tftp" "${OUT_DIR}/modules" "${BUILD_DIR}"

KERNEL_VERSION="${KERNEL_VERSION:-6.12.123}"
KERNEL_SHA256="${KERNEL_SHA256:-392e4f76ff9c70efabf4dc6d35ed340934b8b8c58e1c02fe8e19c53d842d37d5}"
export KBUILD_BUILD_TIMESTAMP="@${SOURCE_DATE_EPOCH:-1704067200}" KBUILD_BUILD_USER=mist KBUILD_BUILD_HOST=builder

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
printf "%s  %s\n" "$KERNEL_SHA256" "$TARBALL" | sha256sum -c -
if [ ! -d "linux-${KERNEL_VERSION}" ]; then
    tar -xf "${TARBALL}"
fi

cd "linux-${KERNEL_VERSION}"
make ARCH=x86_64 x86_64_defconfig
./scripts/kconfig/merge_config.sh -m .config "${SCRIPT_DIR}/config-6.12-x86_64"
make ARCH=x86_64 olddefconfig
for option in R8169 IGC VMD BLK_DEV_NVME VIRTIO_BLK SCSI_VIRTIO VMWARE_PVSCSI E1000 E1000E VMXNET3 RD_ZSTD FW_LOADER_COMPRESS_ZSTD; do
    grep -Eq "^CONFIG_${option}=[ym]$" .config || { echo "Missing CONFIG_$option" >&2; exit 1; }
done

# A modular or missing fbcon leaves the UEFI client black before userspace.
for option in EFI_STUB FB_EFI FRAMEBUFFER_CONSOLE DRM_FBDEV_EMULATION; do
    grep -qx "CONFIG_${option}=y" .config || { echo "Missing built-in CONFIG_$option" >&2; exit 1; }
done

make -j"${JOBS}" ARCH=x86_64 bzImage modules
rm -rf "${OUT_DIR}/modules"
mkdir -p "${OUT_DIR}/modules"
make ARCH=x86_64 INSTALL_MOD_PATH="${OUT_DIR}/modules" modules_install

modinfo -b "${OUT_DIR}/modules" -k "$(make -s kernelrelease)" r8169 > "${OUT_DIR}/r8169.info"
grep -qi "v000010ECd00008126" "${OUT_DIR}/r8169.info"
grep -q rtl8126a-2.fw "${OUT_DIR}/r8169.info"
grep -q rtl8126a-3.fw "${OUT_DIR}/r8169.info"
install -m 0644 arch/x86/boot/bzImage "${OUT_DIR}/tftp/vmlinuz-mist"
echo "${KERNEL_VERSION}" > "${OUT_DIR}/kernel-version.txt"

echo "Built kernel ${KERNEL_VERSION} -> ${OUT_DIR}/tftp/vmlinuz-mist"
