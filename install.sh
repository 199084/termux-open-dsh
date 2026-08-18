#!/bin/sh
# deepseek-harness 安装脚本
# 用法: ./install.sh [目标目录]
# 默认安装到 ${PREFIX}/bin (Termux), 否则 ~/.local/bin
set -eu

SRC="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/deepseek-harness"

if [ -n "${1:-}" ]; then
    DEST="$1"
elif [ -n "${PREFIX:-}" ] && [ -d "$PREFIX" ]; then
    DEST="$PREFIX/bin"
else
    DEST="$HOME/.local/bin"
fi

mkdir -p "$DEST"
install -m 755 "$SRC" "$DEST/deepseek-harness"
echo "已安装: $DEST/deepseek-harness"
echo "用法: deepseek-harness help"