FROM alpine:3.21 AS builder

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
    git

RUN git clone --depth=1 https://git.kernel.org/pub/scm/linux/kernel/git/firmware/linux-firmware.git /tmp/fw && \
    mkdir -p /lib/firmware/intel && \
    for dir in rtl_nic bnx2 bnx2x tigon e100 realtek; do \
        if [ -d "/tmp/fw/${dir}" ]; then cp -a "/tmp/fw/${dir}" /lib/firmware/; fi; \
    done && \
    if [ -d "/tmp/fw/intel/ice" ]; then cp -a "/tmp/fw/intel/ice" /lib/firmware/intel/; fi && \
    find /lib/firmware -type f ! -name '*.zst' -exec zstd --rm -q -9 {} + && \
    rm -rf /tmp/fw /var/cache/apk/* /usr/share/doc /usr/share/man

COPY rootfs/ /
RUN chmod +x /init /usr/local/bin/*.sh
