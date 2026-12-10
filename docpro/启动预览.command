#!/bin/zsh
set -eu
cd -- "${0:A:h}"
# Finder 启动时也能找到已安装的 Homebrew Node/Python。
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! python3 -B scripts/preview.py start; then
  printf '\n预览未能启动，请查看上方错误。按回车关闭。\n'
  read -r
  exit 1
fi
