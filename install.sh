#!/bin/sh
# deepseek-harness 安装脚本 — 安装启动器与重复 id 检查脚本
# 用法: ./install.sh [目标目录]
# 默认: Termux 的 ${PREFIX}/bin, 否则 ~/.local/bin
set -eu

SRC_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
LAUNCHER="$SRC_DIR/deepseek-harness"
CHECKER="$SRC_DIR/dsh-check-duplicates.js"

[ -f "$LAUNCHER" ] || { printf '错误: 未找到 %s\n' "$LAUNCHER" >&2; exit 1; }

if [ -n "${1:-}" ]; then
    DEST="$1"
elif _cur="$(command -v deepseek-harness 2>/dev/null)" && [ -n "$_cur" ]; then
    DEST="$(dirname "$_cur")"
elif [ -n "${PREFIX:-}" ] && [ -d "${PREFIX}" ]; then
    DEST="$PREFIX/bin"
else
    DEST="$HOME/.local/bin"
fi
mkdir -p "$DEST"

install_one() {
    _src="$1"
    _dst="$2"
    if command -v cmp >/dev/null 2>&1 && [ -f "$_dst" ] && cmp -s "$_src" "$_dst"; then
        printf '已是最新: %s\n' "$_dst"
        return 0
    fi
    if command -v install >/dev/null 2>&1; then
        install -m 755 "$_src" "$_dst"
    else
        cp "$_src" "$_dst"
        chmod 755 "$_dst"
    fi
    printf '已安装: %s\n' "$_dst"
}

install_one "$LAUNCHER" "$DEST/deepseek-harness"
if [ -f "$CHECKER" ]; then
    install_one "$CHECKER" "$DEST/dsh-check-duplicates.js"
else
    printf '提示: 未找到 %s, 跳过; 启动器的自动修复会退化为手动检查\n' "$CHECKER"
fi

case ":$PATH:" in
    *":$DEST:"*) ;;
    *) printf '提示: %s 不在 PATH 中, 请把它加入 PATH\n' "$DEST" ;;
esac
printf '用法: deepseek-harness help\n'
