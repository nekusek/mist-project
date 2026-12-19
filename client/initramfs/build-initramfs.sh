#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out}"
WORK_DIR="${SCRIPT_DIR}/build"

mkdir -p "${OUT_DIR}/tftp" "${WORK_DIR}"

if [[ ${MIST_SKIP_ROOTFS_BUILD:-0} != 1 ]]; then docker build -t mist-initramfs-rootfs:latest "${SCRIPT_DIR}"; fi

rm -rf "${WORK_DIR}/rootfs"
mkdir -p "${WORK_DIR}/rootfs"

CID="$(docker create mist-initramfs-rootfs:latest /init)"
trap 'docker rm -f "${CID}" >/dev/null 2>&1 || true' EXIT
docker export "${CID}" | tar -C "${WORK_DIR}/rootfs" -xf -

if [ -d "${OUT_DIR}/modules/lib/modules" ]; then
    rm -rf "${WORK_DIR}/rootfs/lib/modules"
    cp -a "${OUT_DIR}/modules/lib/modules" "${WORK_DIR}/rootfs/lib/modules"
    KVER="$(find "${WORK_DIR}/rootfs/lib/modules" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | head -n1)"
    if [ -n "${KVER}" ]; then
        rm -rf \
            "${WORK_DIR}/rootfs/lib/modules/${KVER}/kernel/sound" \
            "${WORK_DIR}/rootfs/lib/modules/${KVER}/kernel/drivers/gpu" \
            "${WORK_DIR}/rootfs/lib/modules/${KVER}/kernel/drivers/media"
        if command -v depmod >/dev/null 2>&1; then
            depmod -b "${WORK_DIR}/rootfs" "${KVER}"
        fi
    fi
fi

chmod -R u+rX "${WORK_DIR}/rootfs"
(
    cd "${WORK_DIR}/rootfs"
    find . -print0 | LC_ALL=C sort -z | cpio --null -o --reproducible --format=newc --owner=+0:+0 | zstd -f -T0 -15 -o "${OUT_DIR}/tftp/initramfs-mist.cpio.zst"
)

echo "Built initramfs -> ${OUT_DIR}/tftp/initramfs-mist.cpio.zst"
