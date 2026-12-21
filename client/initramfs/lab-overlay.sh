#!/usr/bin/env bash
# Linux unpacks concatenated initramfs archives in order. Ship only these
# replacement files until the next complete PXE build replaces lab-6bd66fd.
set -euo pipefail
cd "$(dirname "$0")"
archive=lab-6bd66fd.cpio.zst
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
files=(init usr/local/bin/{disk-helper,task-capture,task-deploy,task-register,task-interactive-reg}.sh)
for file in "${files[@]}"; do
    install -Dm755 "rootfs/$file" "$stage/$file"
    touch -d @1704067200 "$stage/$file"
done
(
    cd "$stage"
    printf '%s\n' "${files[@]}" | cpio --quiet --reproducible -o -H newc --owner=+0:+0
) >"$stage/expected.cpio"
case "${1:---check}" in
    --build) zstd -q -c -9 "$stage/expected.cpio" >"$archive" ;;
    --check) zstd -qdc "$archive" | cmp - "$stage/expected.cpio" ;;
    *) echo "Use --build or --check" >&2; exit 1 ;;
esac
