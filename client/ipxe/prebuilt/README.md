# Optional iPXE USB keyboard loader

`snponly-usb.efi` is an unsigned UEFI x86-64 build of [iPXE](https://ipxe.org/) with the Mist chain script. It uses the boot NIC via firmware and includes the native USB keyboard driver. It can take over USB controllers, so test on a single machine with built-in Ethernet first. The default Mist boot files are unchanged.

On lab servers that used to exit directly to firmware, this loader also handles **Boot from local disk**. When the menu returns with the local item selected (manually or by timeout), it tries the Windows Boot Manager path on x64 UEFI. An updated server handles this itself and clears the selection to avoid a second attempt. A missing loader or a failed launch returns control to firmware.

- [Installation and rollback (English)](../../../deploy/docs/operations-en.md#usb-keyboard-in-the-uefi-menu)
- [Instalacja i wycofanie zmiany (polski)](../../../deploy/docs/operations-pl.md#klawiatura-usb-w-menu-uefi)

## License and corresponding source

The loader is distributed under [GPL version 2 or later](COPYING.GPLv2). The iPXE source archive includes the original copyright notices.

- [Complete iPXE source archive](https://github.com/nekusek/mist-project/releases/download/lab-6bd66fd/ipxe-486841f.tar.gz) at commit `486841fd375ae5c00b1afab2c68fec7b99a22709`. Archive SHA-256 is `6b2400232e6d85f15b5536ef2ebce1e3e55ce135d90aff7363ab62f2a9c6713c`.
- Mist [build instructions and configuration](../build-ipxe.sh) and [embedded script](../chain.ipxe).

From the repository root, run `bash client/ipxe/build-ipxe.sh --usb-keyboard` to fetch the pinned source and build only this variant. The output is `client/out/tftp/snponly-usb.efi`. The build uses the iPXE target `bin-x86_64-efi/snponly--usbkbd.efi`.
