#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

"${SCRIPT_DIR}/ipxe/build-ipxe.sh"
"${SCRIPT_DIR}/kernel/build-kernel.sh"
"${SCRIPT_DIR}/initramfs/build-initramfs.sh"

echo "All client boot artifacts generated in ${SCRIPT_DIR}/out/tftp"
