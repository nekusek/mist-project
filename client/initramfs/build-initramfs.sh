#!/usr/bin/env bash
set -euo pipefail
export PATH="${PATH:-/usr/bin:/bin}:/usr/local/sbin:/usr/sbin:/sbin"
command -v depmod >/dev/null || { echo 'Missing depmod. Install kmod before building the initramfs.' >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/../out}"
WORK_DIR="${MIST_INITRAMFS_WORK_DIR:-${SCRIPT_DIR}/build}"

mkdir -p "${OUT_DIR}/tftp" "${WORK_DIR}"

if [[ ${MIST_SKIP_ROOTFS_BUILD:-0} != 1 ]]; then docker build -t mist-initramfs-rootfs:latest "${SCRIPT_DIR}"; fi

rm -rf "${WORK_DIR}/rootfs"
mkdir -p "${WORK_DIR}/rootfs"

CID="$(docker create mist-initramfs-rootfs:latest /init)"
trap 'docker rm -f "${CID}" >/dev/null 2>&1 || true' EXIT
docker export "${CID}" | tar -C "${WORK_DIR}/rootfs" -xf -

if [[ ! -s "$OUT_DIR/kernel-version.txt" || ! -d "$OUT_DIR/modules/lib/modules/$(cat "$OUT_DIR/kernel-version.txt")" ]]; then
    echo "Build the matching kernel and modules first" >&2
    exit 1
fi
if [ -d "${OUT_DIR}/modules/lib/modules" ]; then
    rm -rf "${WORK_DIR}/rootfs/lib/modules"
    cp -a "${OUT_DIR}/modules/lib/modules" "${WORK_DIR}/rootfs/lib/modules"
    KVER="$(find "${WORK_DIR}/rootfs/lib/modules" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | head -n1)"
    if [ -n "${KVER}" ]; then
        rm -rf \
            "${WORK_DIR}/rootfs/lib/modules/${KVER}/kernel/sound" \
            "${WORK_DIR}/rootfs/lib/modules/${KVER}/kernel/drivers/gpu" \
            "${WORK_DIR}/rootfs/lib/modules/${KVER}/kernel/drivers/media"
        rm -f "${WORK_DIR}/rootfs/lib/modules/${KVER}/build" "${WORK_DIR}/rootfs/lib/modules/${KVER}/source"
        depmod -b "${WORK_DIR}/rootfs" "${KVER}"
    fi
fi

chmod -R u+rX "${WORK_DIR}/rootfs"
(
    cd "${WORK_DIR}/rootfs"
    find . -exec touch -h -d "@${SOURCE_DATE_EPOCH:-1704067200}" {} +
    find . -print0 | LC_ALL=C sort -z | cpio --null -o --reproducible --format=newc --owner=+0:+0 | zstd -f -T0 -15 -o "${OUT_DIR}/tftp/initramfs-mist.cpio.zst"
)

echo "Built initramfs -> ${OUT_DIR}/tftp/initramfs-mist.cpio.zst"
