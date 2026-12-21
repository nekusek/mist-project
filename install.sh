#!/usr/bin/env bash
# Install the pinned Lab package by default. --source rebuilds the server and client.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
MIST_INSTALL_LIBRARY=1 source ./scripts/install.sh

LAB_TAG=lab-6bd66fd
LAB_ARCHIVE=mist-$LAB_TAG-amd64.tar.gz
LAB_SHA256=4eb40473ce4e98553e5d8e6ced6bb297c78dc16e148123086afe2c8879db1cc3
LAB_CLIENT_SHA256=519f1de53b3750aee28a205330ce8103b4a1a717ae05f7d713741e3c4db20269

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
    # Both fresh installs and --update use the same verified PXE client.
    # Remove this overlay when the next full release includes these scripts.
    local initrd=initramfs-mist.cpio.zst
    msg 'Applying PXE client update (Partclone and host disks)' \
        'Aktualizuję klienta PXE (Partclone i wybór dysków)'
    cat "client/initramfs/$LAB_TAG.cpio.zst" >>"$MIST_ASSET_DIR/$initrd"
    [[ $(sha256sum <"$MIST_ASSET_DIR/$initrd") == "$LAB_CLIENT_SHA256  -" ]] || \
        die 'Invalid PXE client checksum.' 'Błędna suma kontrolna klienta PXE.'
    sed -i "/  initramfs-mist[.]cpio[.]zst$/s/^[0-9a-f]*/$LAB_CLIENT_SHA256/" "$MIST_ASSET_DIR/checksums.txt"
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
    --update) [[ $# == 1 || ( $# == 2 && $2 == /* ) ]] ||
                  die "Use --update alone or with an absolute path to the server package." "Użyj --update lub podaj pełną ścieżkę do paczki serwera."
              if [[ $# == 2 ]]; then
                  [[ -e $2 ]] || die "Package not found on this server at '$2'. Copy the .gz file there and retry." \
                      "Na serwerze brakuje pliku '$2'. Skopiuj tam paczkę .gz i spróbuj ponownie."
                  [[ -f $2 && -r $2 && -s $2 ]] || die "Expected a readable, non-empty package file at '$2'." \
                      "Pod ścieżką '$2' podaj niepusty plik paczki z prawem odczytu."
              fi
              source ./scripts/upgrade-lab.sh
              upgrade_lab "${2:-}" ;;
    --source) shift; main --checkout "$@" </dev/null ;;
    --help|-h) echo 'sudo bash install.sh [--source] [--check | --plan]'
               echo "sudo bash install.sh --update  (lab-f6b1a61, lab-30eb5e7, lab-042682e, lab-9cd2b17, $LAB_TAG → $LAB_TAG + PXE)"
               echo 'sudo bash install.sh --update /tmp/mist-disks-amd64.gz'
               echo 'amd64 • Mist Lab • --source: local build / kompilacja lokalna' ;;
    *) main --lab "$@" </dev/null ;;
esac
