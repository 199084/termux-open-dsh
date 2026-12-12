#!/bin/sh
# Install one canonical launcher plus helpers; dshweb points to the same entry.
set -eu
SRC_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ -n "${1:-}" ]; then
    DEST="$1"
elif _cur="$(command -v deepseek-harness 2>/dev/null)" && [ -n "$_cur" ]; then
    DEST="${_cur%/*}"
elif [ -n "${PREFIX:-}" ] && [ -d "$PREFIX" ]; then
    DEST="$PREFIX/bin"
else
    DEST="$HOME/.local/bin"
fi
mkdir -p "$DEST"
DEST="$(CDPATH= cd -- "$DEST" && pwd)"
command -v node >/dev/null 2>&1 || { printf '错误: 请先安装 Node.js (DSH 需要 Node 22+)\n' >&2; exit 1; }

install_one() {
    _src="$SRC_DIR/$1"
    _dst="$DEST/$1"
    [ -f "$_src" ] || { printf '错误: 未找到 %s\n' "$_src" >&2; exit 1; }
    if [ -f "$_dst" ] && cmp -s "$_src" "$_dst"; then
        return
    fi
    # Keep each replaced version once. Rename rather than truncate shared hard links.
    if [ -e "$_dst" ] || [ -L "$_dst" ]; then
        mkdir -p "$DEST/.dsh-launcher-backup"
        cp -p "$_dst" "$DEST/.dsh-launcher-backup/$1.$(date +%Y%m%d%H%M%S).$$"
    fi
    cp "$_src" "$_dst.tmp.$$"
    chmod 755 "$_dst.tmp.$$"
    mv -f "$_dst.tmp.$$" "$_dst"
    printf '已安装: %s\n' "$_dst"
}

for _file in deepseek-harness dsh-runtime-cache.cjs dsh-check-duplicates.js dsh-compat-fix.js dsh-client-speedup.js dsh-combo-cache.js; do
    install_one "$_file"
done
if [ "$SRC_DIR" != "$DEST" ]; then
    if [ -e "$DEST/dshweb" ] && [ ! -L "$DEST/dshweb" ]; then
        mkdir -p "$DEST/.dsh-launcher-backup"
        cp -p "$DEST/dshweb" "$DEST/.dsh-launcher-backup/dshweb.$(date +%Y%m%d%H%M%S).$$"
    fi
    ln -sfn deepseek-harness "$DEST/dshweb"
fi
case ":$PATH:" in
    *":$DEST:"*) ;;
    *) printf '提示: 请把 %s 加入 PATH\n' "$DEST" ;;
esac
printf '用法: deepseek-harness start（或 dshweb）\n'
