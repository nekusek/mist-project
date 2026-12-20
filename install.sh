#!/usr/bin/env bash
# Reuse pinned PXE assets. --source rebuilds the entire client as well.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
MIST_INSTALL_LIBRARY=1 source ./scripts/install.sh

LAB_TAG=lab-9cd2b17
LAB_ARCHIVE=mist-$LAB_TAG-amd64.tar.gz
LAB_SHA256=81ddcdde32460febed973329614f397dde75948a2abe865cdaaa73c0018f1b84

download_lab() {
    step "Downloading Mist $LAB_TAG (39 MiB) and verifying SHA256" "Pobieranie Mist $LAB_TAG (39 MiB) i weryfikacja SHA256"
    BASE="https://github.com/nekusek/mist-project/releases/download/$LAB_TAG"
    unset MIST_ASSET_DIR
    fetch "$LAB_ARCHIVE" || die 'Download failed. Retry or use --source for a slow local build.' \
        'Pobieranie nie powiodło się. Spróbuj ponownie lub użyj --source do długiej kompilacji lokalnej.'
    # The checkout pins the digest independently of the files on the release server.
    local archive="$TMP_DIR/$LAB_ARCHIVE"
    [[ $(sha256sum <"$archive") == "$LAB_SHA256  -" ]] || \
        die 'Invalid archive SHA256. Refusing to unpack.' 'Błędna suma SHA256. Przerywam przed rozpakowaniem.'
    tar --no-same-owner -xzf "$archive" -C "$TMP_DIR" mist-lab/assets
    MIST_ASSET_DIR="$TMP_DIR/mist-lab/assets"
}

# Reuse the pinned boot files until a release includes the first-login API.
# Build outside the checkout so sudo never leaves root-owned frontend files.
install_tool() {
    local url=$1 checksum=$2 archive="$TMP_DIR/tool.tar.gz"
    curl -fSL --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 12 \
        --max-time 360 -o "$archive" "$url"
    [[ $(sha256sum <"$archive") == "$checksum  -" ]] ||
        die "Tool checksum failed: $url" "Nieprawidłowa suma narzędzia $url"
    tar --no-same-owner -xzf "$archive" -C "$TMP_DIR"
}

build_console() {
    step 'Building the console and Mist server from this checkout' 'Budowanie panelu i serwera Mist z bieżącego kodu'
    local src="$TMP_DIR/src" revision
    revision=$(git rev-parse --short HEAD 2>/dev/null || echo local)
    mkdir -p "$src/web"
    cp -R cmd internal go.mod go.sum "$src/"
    cp -R web/{embed.go,index.html,package.json,package-lock.json,public,src,tsconfig.json,vite.config.ts} "$src/web/"
    (
        export GOTOOLCHAIN=local CGO_ENABLED=0
        if ! go version 2>/dev/null | grep -q ' go1\.26\.12 '; then
            install_tool https://go.dev/dl/go1.26.12.linux-amd64.tar.gz \
                625e6b3f7170876645a980a9c5813c1bba8b3182ba2d06f002b8dcbb599b9f1f
            export PATH="$TMP_DIR/go/bin:$PATH"
        fi
        if ! command -v npm >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0] < 22 ? 1 : 0)' 2>/dev/null; then
            if [[ "$DISTRO" == alpine ]]; then
                (umask 022; busy apk add --no-cache nodejs npm)
            else
                install_tool https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-x64.tar.gz \
                    041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463
                export PATH="$TMP_DIR/node-v22.24.0-linux-x64/bin:$PATH"
            fi
        fi
        cd "$src/web"
        busy npm ci --no-audit --no-fund --ignore-scripts
        busy npm run build
        cd "$src"
        busy go mod download
        go mod verify
        busy go build -mod=readonly -trimpath -ldflags="-s -w -X main.Version=main-$revision" \
            -o "$MIST_ASSET_DIR/mist-server-linux-amd64" ./cmd/mist
    )
    (
        cd "$MIST_ASSET_DIR"
        # Verify the original boot files before replacing the server checksum.
        awk '$2!="mist-server-linux-amd64"' checksums.txt >boot.sha256
        sha256sum -c boot.sha256
        sha256sum mist-server-linux-amd64 >checksums.txt
        cat boot.sha256 >>checksums.txt
    )
}


source_packages() {
    local deps=(cpio zstd kmod)
    if ! command -v docker >/dev/null; then deps+=(docker.io); fi
    printf '  + %s\n' "${deps[@]}"
    DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=2 install -y "${deps[@]}"
    command -v depmod >/dev/null || die 'Missing depmod. Check the kmod package before building.' \
        'Brak depmod. Przed kompilacją sprawdź pakiet kmod.'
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

case "${1:-}" in
    --update) [[ $# == 1 ]] || die "Use --update alone." "Użyj samego --update."
              source ./scripts/upgrade-lab.sh
              upgrade_lab ;;
    --source) shift; main --checkout "$@" </dev/null ;;
    --help|-h) echo 'sudo bash install.sh [--source] [--check | --plan]'
               echo "sudo bash install.sh --update  (lab-f6b1a61, lab-30eb5e7, lab-042682e → $LAB_TAG)"
               echo 'amd64 • main + Mist Lab PXE • --source: rebuild PXE / kompiluj także PXE' ;;
    *) main --lab "$@" </dev/null ;;
esac
