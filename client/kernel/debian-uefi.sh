#!/usr/bin/env bash
# Build an extra initramfs layer using only in-tree Debian modules. Do not copy
# the server's own initrd (it may contain local credentials and storage config).
set -euo pipefail
export PATH="$PATH:/usr/sbin:/sbin"
root=${1%/} version=$2 output=$3
[[ $version =~ ^[0-9][0-9a-zA-Z.+~-]*-amd64$ ]]
for option in EFI_STUB FB_EFI FRAMEBUFFER_CONSOLE RD_ZSTD FW_LOADER_COMPRESS_ZSTD; do
    grep -qx "CONFIG_$option=y" "$root/boot/config-$version" || { echo "Missing CONFIG_$option=y" >&2; exit 1; }
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
base="lib/modules/$version"
mkdir -p "$tmp/fs/$base"
cp "$root/$base"/modules.{builtin,builtin.modinfo,order} "$tmp/fs/$base/"
for name in r8169 realtek igc e1000 e1000e igb ixgbe tg3 bnxt_en atlantic virtio_pci virtio_net \
    virtio_blk virtio_scsi sd_mod nvme ahci vmd xhci_pci ehci_pci usbhid hid_generic efivarfs \
    vmw_pvscsi vmxnet3 hv_netvsc hv_storvsc usb_storage r8152 ax88179_178a vfat; do
    modprobe -C /dev/null --show-depends -d "${root:-/}" -S "$version" "$name" >>"$tmp/deps"
done
awk '$1=="insmod" {print $2}' "$tmp/deps" | sort -u >"$tmp/modules"
while read -r path; do
    rel=${path#*/lib/modules/"$version"/}
    [[ $rel == kernel/* && $rel != *..* ]] || { echo "Unexpected module: $path" >&2; exit 1; }
    dst=$tmp/fs/$base/$rel
    mkdir -p "$(dirname "$dst")"
    case $path in
        *.ko.xz) xz -dc "$path" >"${dst%.xz}" ;;
        *.ko.zst) zstd -qdc "$path" >"${dst%.zst}" ;;
        *.ko) cp "$path" "$dst" ;;
        *) exit 1 ;;
    esac
done <"$tmp/modules"
depmod -b "$tmp/fs" "$version"
for name in r8169 igc e1000 xhci_pci usbhid nvme; do
    modprobe -C /dev/null --show-depends -d "$tmp/fs" -S "$version" "$name" >/dev/null
done
client=$(dirname "$0")/../initramfs/rootfs
install -m 755 "$client/init" "$tmp/fs/init"
for script in task-register task-interactive-reg task-capture task-deploy disk-helper; do
    install -Dm755 "$client/usr/local/bin/$script.sh" "$tmp/fs/usr/local/bin/$script.sh"
done
(cd "$tmp/fs" && find . -print0 | LC_ALL=C sort -z | cpio --quiet --null -o -H newc --owner=0:0) | zstd -q -3 -c >"$output"
