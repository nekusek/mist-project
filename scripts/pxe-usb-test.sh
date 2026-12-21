#!/usr/bin/env bash
# One-machine test for the Debian/systemd installer. Run from a terminal as root.
set -euo pipefail

fail() { echo "$*" >&2; exit 1; }
cd "$(dirname "${BASH_SOURCE[0]}")/.."
conf=/etc/mist/pxe.conf
loader=client/ipxe/prebuilt/snponly-usb.efi
[[ $EUID == 0 ]] || fail 'Uruchom jako root.'
[[ -f $conf && ! -L $conf ]] || fail "Brak zwykłego pliku $conf."
grep -Eq '^dhcp-range=[0-9.]+,proxy$' "$conf" ||
    fail 'Mist nie działa w trybie ProxyDHCP. Nie zmieniono konfiguracji.'
grep -q 'mistusb' "$conf" && fail 'Test USB jest już skonfigurowany.'
root=$(sed -n 's/^tftp-root=//p' "$conf")
[[ $root == /* && -f $root/snponly.efi ]] || fail 'Sprawdź katalog TFTP i plik snponly.efi.'
systemctl is-active --quiet mist-pxe || fail 'Usługa mist-pxe nie działa.'
sha256sum -c client/ipxe/prebuilt/SHA256SUMS

echo 'Test dwukrotnie zrestartuje mist-pxe. Poczekaj, aż inne komputery zakończą pobieranie plików przez TFTP.'
read -rp 'MAC przewodowej karty sieciowej MSI (np. 00:11:22:33:44:55, Enter anuluje): ' mac
mac=${mac//-/:}
[[ $mac =~ ^([[:xdigit:]]{2}:){5}[[:xdigit:]]{2}$ ]] || fail 'Anulowano. Wymagany jest pełny adres MAC.'

tmp=$(mktemp -d /etc/mist/usb-test.XXXXXXXX)
cp -p "$conf" "$tmp/original"
restore() {
    trap - EXIT INT TERM HUP
    if [[ -e $tmp/active ]]; then
        if ! cmp -s "$tmp/test" "$conf"; then
            echo "Konfiguracja zmieniła się podczas testu. Sprawdź $conf i kopię $tmp/original." >&2
            exit 1
        fi
        mv -f "$tmp/original" "$conf"
        systemctl restart mist-pxe
        echo 'Przywrócono pierwotną konfigurację PXE.'
    fi
    rm -f "$tmp/original" "$tmp/test" "$tmp/next" "$tmp/active"
    rmdir "$tmp"
}
trap restore EXIT
trap 'exit 1' INT TERM HUP

# Match both EFI architecture codes in the installer-generated proxy config.
awk -v mac="$mac" '
    BEGIN { print "dhcp-mac=set:mistusb," mac }
    /^pxe-service=(BC_EFI|X86-64_EFI),"Mist UEFI",snponly[.]efi$/ ||
    /^dhcp-boot=tag:efi,snponly[.]efi,,[0-9.]+$/ {
        print substr($0,1,index($0,"=")) "tag:!mistusb," substr($0,index($0,"=")+1)
        sub(/=/, "=tag:mistusb,")
        sub(/snponly[.]efi/, "snponly-usb.efi")
        count++
    }
    { print }
    END { if (count != 3) exit 1 }
' "$tmp/original" >"$tmp/test" || fail 'Niestandardowe reguły PXE. Przerwano bez zmian.'
dnsmasq --test --conf-file="$tmp/test"
if [[ -e $root/snponly-usb.efi || -L $root/snponly-usb.efi ]]; then
    cmp -s "$loader" "$root/snponly-usb.efi" || fail 'Istniejący snponly-usb.efi jest inny. Przerwano bez nadpisywania.'
else
    install -m 0644 "$loader" "$root/snponly-usb.efi"
fi
install -m 0644 "$tmp/test" "$tmp/next"
cmp -s "$tmp/original" "$conf" || fail 'Zmieniono konfigurację. Przerwano test.'
echo "Kopia na wypadek awarii zasilania: $tmp/original"
touch "$tmp/active"
mv -f "$tmp/next" "$conf"
systemctl restart mist-pxe
echo "Uruchom przez PXE komputer $mac i sprawdź strzałki. Pozostaw terminal otwarty."
read -rp 'Po teście naciśnij Enter, żeby przywrócić konfigurację PXE. ' _
