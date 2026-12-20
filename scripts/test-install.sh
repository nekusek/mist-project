#!/bin/sh
set -eu
cd "$(dirname "$0")"
sh -s -- --check <install.sh
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
export MIST_INSTALL_LIBRARY=1
# Reproduce the minimal PATH inherited by root after su on Debian.
(
    PATH=/usr/bin:/bin
    . ./install.sh
    case ":$PATH:" in *:/usr/sbin:*) ;; *) exit 1 ;; esac
    if [ -x /usr/sbin/depmod ] || [ -x /sbin/depmod ]; then
        command -v depmod >/dev/null
    fi
)
cp install.sh "$TMP_DIR/functions"
# shellcheck disable=SC1091
. "$TMP_DIR/functions"
export BASE=https://example.invalid
unset MIST_ASSET_DIR
curl() {
    echo "$*" >>"$TMP_DIR/calls"
    case " $* " in *" --max-time "*" --retry "*) ;; *) exit 1 ;; esac
    [ "$1" = -4 ]
}
fetch test
test "$(wc -l <"$TMP_DIR/calls")" -eq 2
echo sample >"$TMP_DIR/test"
: >"$TMP_DIR/checksums.txt"
if (verify test); then exit 1; fi
(cd "$TMP_DIR"; sha256sum test >checksums.txt)
verify test
echo changed >"$TMP_DIR/test"
if (verify test); then exit 1; fi
if command -v script >/dev/null; then
    printf '\nBATCH=0\nprompt "interactive" "default"\necho "shell still reading"\n' >>"$TMP_DIR/functions"
    result=$(printf 'answer\n' | script -qec "cat '$TMP_DIR/functions' | sh" /dev/null)
    echo "$result" | tr -d '\r' | grep -Fx 'interactive [default] answer'
    echo "$result" | grep 'shell still reading'
fi
