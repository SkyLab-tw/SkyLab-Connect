#!/bin/sh
set -e
# deb 傳 remove，rpm 傳 0；升級時不停止服務，由新版的 postinstall 重新啟動
case "$1" in
  remove | 0)
    if [ -d /run/systemd/system ]; then
      systemctl disable --now skylab-connect.service || true
    fi
    ;;
esac
