#!/bin/sh
set -e
if [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
fi
# deb 傳 remove 或 purge，rpm 傳 0；登入憑證與設定只在 apt purge 時刪除
case "$1" in
  remove | 0) rm -rf /usr/lib/skylab-connect ;;
  purge) rm -rf /usr/lib/skylab-connect /var/lib/skylab-connect ;;
esac
