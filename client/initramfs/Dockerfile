FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2

RUN apk add --no-cache \
    alpine-base \
    bash \
    busybox \
    busybox-extras \
    eudev \
    kmod \
    iproute2 \
    ethtool \
    curl \
    jq \
    zstd \
    parted \
    gptfdisk \
    util-linux \
    util-linux-misc \
    ntfs-3g \
    ntfs-3g-progs \
    e2fsprogs \
    e2fsprogs-extra \
    xfsprogs \
    btrfs-progs \
    dosfstools \
    nvme-cli \
    dmidecode \
    efibootmgr \
    pciutils \
    lsblk \
    partclone \
    udpcast \
    sfdisk \
    coreutils \
    linux-firmware-rtl_nic linux-firmware-realtek linux-firmware-bnx2 \
    linux-firmware-bnx2x linux-firmware-e100 linux-firmware-tigon

RUN set -eu; for revision in 2 3; do \
      file="/lib/firmware/rtl_nic/rtl8126a-$revision.fw"; \
      test -s "$file" || zstd -t "$file.zst"; \
    done; \
    for cmd in sfdisk blockdev partclone.ext4 partclone.ntfs partclone.fat32 partclone.btrfs partclone.xfs udp-receiver udhcpc udevd; do command -v "$cmd"; done; \
    rm -rf /var/cache/apk/* /usr/share/doc /usr/share/man

COPY rootfs/ /
RUN chmod +x /init /usr/local/bin/*.sh /usr/local/bin/udhcpc.script
