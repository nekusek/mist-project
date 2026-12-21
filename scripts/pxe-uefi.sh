#!/usr/bin/env bash
# Optional Debian 13 compatibility kernel for the lab PXE client.
set -euo pipefail
export PATH="$PATH:/usr/sbin:/sbin"
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fail() { echo "$*" >&2; exit 1; }
[[ $EUID = 0 ]] || fail 'Uruchom jako root.'
[[ $# == 0 || ( $# == 1 && $1 == --restore ) ]] || fail 'bash scripts/pxe-uefi.sh [--restore]'
exec 9>/run/mist-lab-update.lock
flock -n 9 || fail 'Trwa aktualizacja.'
tftp=/var/lib/mist/tftp
backup=/var/backups/mist-pxe-uefi
kernel=vmlinuz-mist
initrd=initramfs-mist.cpio.zst
grep -qxF "tftp-root=$tftp" /etc/mist/pxe.conf || fail 'Niestandardowy katalog TFTP.'
for name in "$kernel" "$initrd"; do
    [[ -s $tftp/$name && ! -L $tftp/$name && -f $tftp/$name ]] || fail "Sprawdź $tftp/$name"
done

# Stage on the same filesystem for atomic replacement of each individual file.
tmp=$(mktemp -d "$tftp/.uefi.XXXXXXXX")
changing=no
cleanup() {
    trap - EXIT INT TERM HUP
    if [[ $changing == yes ]]; then
        echo 'Przerwano. Przywracam poprzednie pliki.' >&2
        for name in "$kernel" "$initrd"; do
            mv -fT "$tmp/$name.old" "$tftp/$name" || fail "Sprawdź kopię w $tmp"
        done
    fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
for name in "$kernel" "$initrd"; do cp -p "$tftp/$name" "$tmp/$name.old"; done
if [[ ${1:-} == --restore ]]; then
    [[ -f $backup/original && -f $backup/installed ]] || fail 'Brak kopii lub test nie jest aktywny.'
    (cd "$backup" && sha256sum -c original)
    for name in "$kernel" "$initrd"; do
        digest=$(sha256sum <"$tftp/$name")
        grep -qxF "${digest%% *}  $name" "$backup/installed" "$backup/original" ||
            fail "Plik $name zmienił się poza testem. Nie nadpisano."
        cp -p "$backup/$name" "$tmp/$name"
    done
else
    [[ ! -e $backup ]] || fail "Sprawdź $backup. Do cofnięcia testu użyj --restore."
    [[ $(sha256sum <"$tftp/$kernel") == '676691a599013a443ebfdac45e761a2d1ec753d946c67741b955406cb61a1825  -' ]] ||
        fail 'Niestandardowe jądro PXE. Przerwano bez zmian.'
    for tool in cpio xz zstd modprobe depmod; do
        command -v "$tool" >/dev/null || fail "Brak $tool. Użyj apt install cpio xz-utils zstd kmod"
    done
    version=$(uname -r)
    echo "Przygotowuję klienta PXE na podstawie jądra $version..."
    bash client/kernel/debian-uefi.sh / "$version" "$tmp/layer.zst"
    install -m 0644 "/boot/vmlinuz-$version" "$tmp/$kernel"
    cat "$tmp/$initrd.old" "$tmp/layer.zst" >"$tmp/$initrd"
    chmod 0644 "$tmp/$initrd"
    zstd -qt "$tmp/$initrd"
fi
echo 'Zmiana obejmuje wszystkie komputery startujące przez PXE. Zatrzymaj rozruchy i zadania.'
read -rp 'Kontynuować? [t/N] ' choice
[[ $choice == [Tt] ]] || fail 'Anulowano bez zmian.'
for name in "$kernel" "$initrd"; do cmp -s "$tmp/$name.old" "$tftp/$name" || fail "Zmieniono $name"; done
if [[ ${1:-} != --restore ]]; then
    mkdir -m 0700 "$backup"
    for name in "$kernel" "$initrd"; do cp -p "$tmp/$name.old" "$backup/$name"; done
    (cd "$backup" && sha256sum "$kernel" "$initrd" > original)
    (cd "$tmp" && sha256sum "$kernel" "$initrd") >"$backup/installed"
fi
changing=yes
# The new initrd retains modules for both kernels.
if [[ ${1:-} == --restore ]]; then
    mv -fT "$tmp/$kernel" "$tftp/$kernel"
    mv -fT "$tmp/$initrd" "$tftp/$initrd"
    changing=no
    mv -T "$backup" "$backup.restored-$(date +%s)"
    echo 'Przywrócono poprzedni zestaw PXE.'
else
    mv -fT "$tmp/$initrd" "$tftp/$initrd"
    mv -fT "$tmp/$kernel" "$tftp/$kernel"
    changing=no
    echo "Gotowe. Uruchom przez PXE i wybierz Quick host registration."
    echo "Kopia: $backup. Powrót: bash scripts/pxe-uefi.sh --restore"
fi
