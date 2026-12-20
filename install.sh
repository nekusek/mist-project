#!/usr/bin/env bash
# Build the checked-out Mist tree. The standalone release installer stays POSIX sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
MIST_INSTALL_LIBRARY=1 source ./scripts/install.sh

source_packages() {
    local deps=(cpio zstd kmod)
    if ! command -v docker >/dev/null; then deps+=(docker.io); fi
    printf '  + %s\n' "${deps[@]}"
    DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=2 install -y "${deps[@]}"
    if ! docker info >/dev/null 2>&1; then
        systemctl start docker
        docker info >/dev/null
    fi
}

build_checkout() {
    local out="$TMP_DIR/out" image
    export BUILDKIT_PROGRESS=plain
    step "Building iPXE, Linux, the web console and Mist server" "Kompilacja iPXE, Linuksa, panelu WWW i serwera Mist"
    msg "The first kernel build can take a long time. Docker will cache it." "Pierwsza kompilacja jądra może długo potrwać. Docker zachowa wynik."
    docker build --iidfile "$TMP_DIR/image" --build-arg "JOBS=$jobs" -f scripts/source.Dockerfile .
    image=$(cat "$TMP_DIR/image")
    build_container=$(docker create "$image" /bin/true)
    mkdir -p "$out"
    docker cp "$build_container:/out/." "$out/"
    docker rm "$build_container" >/dev/null
    build_container=''
    step "Building the Alpine PXE client and packing the initramfs" "Budowanie klienta PXE Alpine i pakowanie initramfs"
    OUT_DIR="$out" MIST_INITRAMFS_WORK_DIR="$TMP_DIR/pack" MIST_SKIP_ROOTFS_BUILD=0 bash client/initramfs/build-initramfs.sh
    MIST_ASSET_DIR="$out/tftp"
    (
        cd "$MIST_ASSET_DIR"
        sha256sum mist-server-linux-amd64 snponly.efi ipxe.efi undionly.kpxe \
            vmlinuz-mist initramfs-mist.cpio.zst >checksums.txt
    )
}

main --checkout "$@" </dev/null
