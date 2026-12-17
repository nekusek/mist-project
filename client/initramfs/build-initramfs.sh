#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out}"
WORK_DIR="${SCRIPT_DIR}/build"

mkdir -p "${OUT_DIR}/tftp" "${WORK_DIR}"

docker build -t mist-initramfs-rootfs:latest "${SCRIPT_DIR}"

rm -rf "${WORK_DIR}/rootfs"
mkdir -p "${WORK_DIR}/rootfs"

CID="$(docker create mist-initramfs-rootfs:latest /init)"
trap 'docker rm -f "${CID}" >/dev/null 2>&1 || true' EXIT
docker export "${CID}" | tar -C "${WORK_DIR}/rootfs" -xf -

if [ -d "${OUT_DIR}/modules/lib/modules" ]; then
    rm -rf "${WORK_DIR}/rootfs/lib/modules"
    cp -a "${OUT_DIR}/modules/lib/modules" "${WORK_DIR}/rootfs/lib/modules"
    KVER="$(ls -1 "${WORK_DIR}/rootfs/lib/modules" | head -n1)"
    if [ -n "${KVER}" ] && command -v depmod >/dev/null 2>&1; then
        depmod -b "${WORK_DIR}/rootfs" "${KVER}"
    fi
fi

(
    cd "${WORK_DIR}/rootfs"
    find . -print0 | cpio --null -ov --format=newc 2>/dev/null | zstd -T0 -19 -o "${OUT_DIR}/tftp/initramfs-mist.cpio.zst"
)

echo "Built initramfs -> ${OUT_DIR}/tftp/initramfs-mist.cpio.zst"
