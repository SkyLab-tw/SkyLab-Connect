#!/bin/sh
set -e
# 只在第一次安裝時啟用；升級時尊重管理者已停用的選擇（移除套件時會連同目錄刪掉這個記號）
marker=/usr/lib/skylab-connect/.enabled
if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  if [ -e "$marker" ]; then
    systemctl try-restart skylab-connect.service || true
  else
    systemctl enable skylab-connect.service
    systemctl restart skylab-connect.service || true
    : >"$marker"
  fi
fi
