FROM debian:13-slim
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    bash curl jq qemu-system-x86 e2fsprogs fdisk cpio zstd diffutils && \
    rm -rf /var/lib/apt/lists/*
