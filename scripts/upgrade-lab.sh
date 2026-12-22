#!/usr/bin/env bash
# Sourced by the checkout installer, after scripts/install.sh.
# shellcheck disable=SC2154
lab_health() {
    curl --noproxy '*' -fsS --max-time 3 "$origin/api/v1/auth/me" |
        jq -e --arg version "$1" '.setup_required == false and .version == $version' >/dev/null
}

lab_finish() {
    local rc=$?
    trap - EXIT INT TERM
    if (( stopped )); then
        set +e
        msg "Update interrupted. Restoring previous service." "Przerwano aktualizację. Przywracam poprzednią usługę." >&2
        if (( swapping )); then
            systemctl stop mist
            if (( uefi )); then
                cp -p "$backup/uefi-installed" "$uefi_dir/installed.rollback" &&
                    mv -fT "$uefi_dir/installed.rollback" "$uefi_dir/installed" || echo "Check $uefi_dir/installed" >&2
            fi
            for i in "${!files[@]}"; do
                cp -p "$backup/${names[i]}" "${staged[i]}" &&
                    mv -fT "${staged[i]}" "${files[i]}" || echo "Restore failed: ${files[i]}" >&2
            done
        fi
        systemctl start mist || echo "Check systemctl status mist. Backup: $backup" >&2
    fi
    if [[ -n $bin_stage ]]; then rm -rf -- "$bin_stage"; fi
    if [[ -n $boot_stage ]]; then rm -rf -- "$boot_stage"; fi
    rm -rf -- "$TMP_DIR"
    exit "$rc"
}

upgrade_lab() (
    set -euo pipefail
    umask 077
    # Read by welcome and step in scripts/install.sh.
    # shellcheck disable=SC2034
    BATCH=0 current=0 total=5
    [[ -t 1 ]] || die 'Run in a terminal.' 'Uruchom w terminalu.'
    welcome
    [[ $EUID == 0 && $(detect_arch) == amd64 && $(detect_init) == systemd ]] ||
        die 'Requires root, amd64 and systemd.' 'Wymagany root, amd64 i systemd.'
    for utility in curl jq flock sha256sum tar systemctl; do
        command -v "$utility" >/dev/null || die "Missing $utility" "Brak $utility"
    done
    exec 9>/run/mist-lab-update.lock
    flock -n 9 || die 'Update already running.' 'Aktualizacja już trwa.'
    unset MIST_DB_PATH MIST_DATA_DIR MIST_TFTP_DIR MIST_LISTEN_ADDR MIST_PUBLIC_URL MIST_IMAGES_DIR
    config=/etc/mist/config.json
    server=/usr/local/bin/mist
    tftp=/var/lib/mist/tftp
    step 'Checking the installed Mist service' 'Sprawdzanie instalacji Mist'
    [[ -f $config && -x $server ]] && systemctl is-active --quiet mist ||
        die 'No running Mist installation.' 'Brak działającej instalacji Mist.'
    jq -e --arg tftp "$tftp" '.tftp_dir==$tftp and (.listen_addr|test("^:[0-9]+$"))' "$config" >/dev/null ||
        die 'Custom TFTP directory or listener.' 'Niestandardowy katalog TFTP lub adres usługi.'
    origin="http://127.0.0.1$(jq -r .listen_addr "$config")"
    files=("$server" "$tftp/undionly.kpxe" "$tftp/initramfs-mist.cpio.zst")
    names=(mist-server-linux-amd64 undionly.kpxe initramfs-mist.cpio.zst)
    # Known lab-f6b1a61, lab-30eb5e7, lab-042682e and lab-9cd2b17 files. Never overwrite local builds.
    old=(b421a9d03e36770cb7699229b897a2c6fd8ef2549ab3c6aeb56779e4f4d2aa74
         2158df7cada83096a8e5f8ac04eb962c58906024a01bf20d25ed2251c4f70cb5
         fe6c890a374b27edada4ba78c916b07022733ad7fc75ad03df791e8f2c574772)
    classic=(91bf8bd651c841713dde60531b0430b529af43fc3eb886fe5ffc8e584fcf8c7e
             d3649a1b61bf229dc222f0d719f58f44cc6cad428530de77e654451c5bd3f8df
             f15676aef667deb6b7045386d981cdb0c7b4c16af5d7b52f305644b74976056f)
    bilingual=(b21ed14bd11f9cba3ab37c54be2e820529d83c99476c8ab63e7e3956c3580282
               d3649a1b61bf229dc222f0d719f58f44cc6cad428530de77e654451c5bd3f8df
               90def7fc23a7063354850b88efd151795e4b56cf4e0a3f142681008df512a89d)
    # lab-9cd2b17 and the original lab-6bd66fd share lab-042682e's initramfs.
    compact_server=0854f5d8c6341c7eeffba07d32a5baf26fec5747507c2faefaffdcdd60742593
    # First Partclone display update from 618decb.
    display_client=3001cfe90b11b73c5a75d9138f35be139a177c7ffa5be009189b969875c6d634
    speed_client=a380d3befc49c67004dffee80d9f91250c69b6bad4fe3ed4646ba87325e147c8
    previous_client=ae8845e698ca8ab5592f3d2175d0ea1f82dc443bd2b87920229d82e5ee0ca5bd
    previous_server=4a9f9f4cc1c4550ddaad406f67dcbd40cb74bb78cd5986b6a0f5cbbb1ce26ba5
    disks_server=cd323e78a6f285cd59017efd32191c444520a5210970053b223659a8923928fd
    # lab-a5dcb3b introduced the packaged disk selectors.
    host_disks_server=ad228eb0bc01395c0fd96c8dfa36e5f13df169805b4f001dd35ff7c677e55eb3
    host_disks_client=519f1de53b3750aee28a205330ce8103b4a1a717ae05f7d713741e3c4db20269
    # lab-719f270 uses the same PXE client as the console animation release.
    dual_boot_server=c8cbbf171787bb01651ea37ff78b6b95281576bbc00a51aa2ea1b15bcfa3fa85
    uefi_dir=/var/backups/mist-pxe-uefi
    uefi=0
    stopped=0 swapping=0 bin_stage='' boot_stage=''
    TMP_DIR=$(mktemp -d)
    trap lab_finish EXIT
    trap 'exit 130' INT TERM
    download_lab
    (cd "$MIST_ASSET_DIR" && sha256sum -c checksums.txt)
    candidate="$MIST_ASSET_DIR/${names[0]}"
    # Keep explicit upgrades with the previous standalone lab-disks package compatible.
    if [[ -n ${1:-} ]]; then
        cp -- "$1" "$TMP_DIR/server.gz"
        [[ $(sha256sum <"$TMP_DIR/server.gz") == '55aafb640e1e319e52ebaee24f3875212f9df9720e401c322a96cbe7623ff249  -' ]] ||
            die 'Invalid disk selection server package.' 'Błędna suma kontrolna paczki serwera.'
        gzip -dc "$TMP_DIR/server.gz" >"$candidate"
        LAB_TAG=lab-disks
    fi
    # The Debian UEFI test keeps a separate kernel and matching modules.
    # Preserve both. Only append our verified userspace layer to a known pair.
    if [[ -d $uefi_dir ]]; then
        uefi=1
        initrd=${names[2]}
        layer=client/initramfs/lab-6bd66fd.cpio.zst
        # Only append a layer matching the verified release, even in a modified checkout.
        layer_size=$(stat -c %s "$layer")
        [[ $layer_size -gt 0 ]] && tail -c "$layer_size" "$MIST_ASSET_DIR/$initrd" | cmp -s - "$layer" ||
            die "PXE layer differs from the release." "Pliki klienta PXE różnią się od wydania."
        (cd "$uefi_dir" && sha256sum -c original) &&
            (cd "$tftp" && sha256sum -c "$uefi_dir/installed") ||
            die "Modified UEFI files or backup." "Zmienione pliki UEFI lub kopia."
        for name in vmlinuz-mist "$initrd"; do
            digest=$(sha256sum <"$tftp/$name")
            grep -qxF "${digest%% *}  $name" "$uefi_dir/installed" ||
                die "Unknown UEFI file." "Nieznany plik UEFI."
        done
        cp "$tftp/$initrd" "$MIST_ASSET_DIR/$initrd"
        if ! tail -c "$layer_size" "$tftp/$initrd" | cmp -s - "$layer"; then
            cat "$layer" >>"$MIST_ASSET_DIR/$initrd"
        fi
        zstd -qt "$MIST_ASSET_DIR/$initrd"
    fi
    changed=0
    for i in "${!files[@]}"; do
        file=${files[i]}
        [[ -f $file && ! -L $file ]] || die "Unexpected path $file" "Sprawdź ścieżkę $file"
        if ! cmp -s "$file" "$MIST_ASSET_DIR/${names[i]}"; then
            digest=$(sha256sum <"$file")
            [[ $digest == "${old[i]}  -" || $digest == "${classic[i]}  -" || $digest == "${bilingual[i]}  -" ||
               ( $i == 0 && ( $digest == "$compact_server  -" || $digest == "$previous_server  -" ||
                 $digest == "$disks_server  -" || $digest == "$host_disks_server  -" ||
                 $digest == "$dual_boot_server  -" ) ) ||
               ( $i == 2 && ( $uefi == 1 || $digest == "$host_disks_client  -" || $digest == "$previous_client  -" ||
                 $digest == "$display_client  -" || $digest == "$speed_client  -" ) ) ]] ||
                die "Unknown build or modified file $file" "Nieznana wersja lub zmieniony plik $file"
            changed=1
        fi
    done
    if (( !changed )); then
        lab_health "$LAB_TAG"
        msg 'Already up to date.' 'Masz już aktualną wersję.'
        exit 0
    fi
    step 'Checking the queue, multicast sessions and configuration' 'Sprawdzanie kolejki, sesji multicast i konfiguracji'
    "$candidate" -config "$config" check-lab-update ||
        die 'Check pending jobs and database.' 'Sprawdź oczekujące zadania i bazę danych.'
    confirm "No PXE boots in progress? Back up and restart Mist with $LAB_TAG + PXE update?" \
        "Czy komputery zakończyły rozruch PXE? Wykonać kopię i zrestartować Mist z $LAB_TAG i aktualizacją PXE?"
    step 'Backing up files and SQLite' 'Tworzenie kopii plików i bazy SQLite'
    mkdir -p /var/backups
    backup=$(mktemp -d /var/backups/mist-XXXXXXXX)
    msg "Backup at $backup" "Kopia w $backup"
    bin_stage=$(mktemp -d "$(dirname "$server")/.mist-XXXXXXXX")
    boot_stage=$(mktemp -d "$tftp/.mist-XXXXXXXX")
    staged=("$bin_stage/mist" "$boot_stage/undionly.kpxe" "$boot_stage/initramfs-mist.cpio.zst")
    modes=(0755 0644 0644)
    for i in "${!files[@]}"; do
        cp -p "${files[i]}" "$backup/${names[i]}"
        install -m "${modes[i]}" "$MIST_ASSET_DIR/${names[i]}" "${staged[i]}"
    done
    if (( uefi )); then
        cp -p "$uefi_dir/installed" "$backup/uefi-installed"
        (cd "$tftp" && sha256sum -c "$backup/uefi-installed")
        (cd "$tftp" && sha256sum vmlinuz-mist; cd "$boot_stage" && sha256sum "$initrd") >"$uefi_dir/installed.new"
    fi
    stopped=1
    systemctl stop mist
    cp -p "$config" "$backup/config.json"
    "${staged[0]}" -config "$config" check-lab-update "$backup/mist.db"
    cp "$backup/mist.db" "$TMP_DIR/check.db"
    "${staged[0]}" -config "$config" preflight "$TMP_DIR/check.db"
    step 'Updating Mist and PXE files, then checking the API' 'Aktualizacja Mist i plików PXE oraz kontrola API'
    swapping=1
    for i in "${!files[@]}"; do
        mv -fT "${staged[i]}" "${files[i]}"
    done
    if (( uefi )); then mv -fT "$uefi_dir/installed.new" "$uefi_dir/installed"; fi
    systemctl start mist
    for _ in {1..15}; do
        if systemctl is-active --quiet mist && lab_health "$LAB_TAG" 2>/dev/null; then
            stopped=0
            msg "Updated to $LAB_TAG + PXE. Boot clients again via PXE." "Zaktualizowano do $LAB_TAG + PXE. Uruchom klientów ponownie przez PXE."
            exit 0
        fi
        sleep 1
    done
    die 'New service failed its health check.' 'Nowa usługa nie przeszła kontroli działania.'
)
