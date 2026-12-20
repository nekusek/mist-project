#!/bin/sh
set -eu
umask 077
export MIST_ASSET_DIR="${1:?Provide the directory containing a built installation set}"
export MIST_PXE_IFACE="${2:?Provide a local IPv4 interface}"
export MIST_MCAST_IFACE="$MIST_PXE_IFACE"
export MIST_HTTP_PORT=19001
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
sed '/^main "\$@"/,$d' "$(dirname "$0")/install.sh" >"$TMP_DIR/functions"
# shellcheck disable=SC1091
. "$TMP_DIR/functions"
ARCH="$(detect_arch)"
export ARCH
export BATCH=1
export REPO=nekusek/mist-project
export MIST_ADMIN_PASSWORD_FILE="$TMP_DIR/random"
head -c 18 /dev/urandom | base64 >"$MIST_ADMIN_PASSWORD_FILE"
for MIST_PXE_MODE in external proxy; do
    export MIST_PXE_MODE
    configure
    stage
    jq -e --arg mode "$MIST_PXE_MODE" '.pxe_mode==$mode and .listen_addr==":19001" and (has("password")|not)' "$TMP_DIR/config.json"
    if [ "$MIST_PXE_MODE" = external ]; then
        if grep -q '^dhcp-' "$TMP_DIR/pxe.conf"; then exit 1; fi
    else
        grep -q ',proxy$' "$TMP_DIR/pxe.conf"
    fi
done
