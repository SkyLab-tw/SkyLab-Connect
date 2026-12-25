#!/bin/sh
# SkyLab Connect 的 Linux 安裝程式；重跑一次就會升級到最新版。
#
#   curl -fsSL https://github.com/SkyLab-tw/SkyLab-Connect/releases/latest/download/install.sh | sudo sh
#   …| sudo sh -s -- --server https://school.example.edu
#
# SKYLAB_DOWNLOAD_URL 可改成別的下載位置（例如校內鏡像或指定版本）。
set -eu

case "${LC_ALL:-${LANG:-}}" in
  zh*) say() { printf '%s\n' "$1"; } ;;
  *) say() { printf '%s\n' "$2"; } ;;
esac
fail() {
  say "$1" "$2" >&2
  exit 1
}

# 整段包成函式，下載到一半斷線時不會執行到不完整的指令
main() {
  base=${SKYLAB_DOWNLOAD_URL:-https://github.com/SkyLab-tw/SkyLab-Connect/releases/latest/download}
  server=
  while [ $# -gt 0 ]; do
    case "$1" in
      --server)
        [ $# -ge 2 ] || fail "--server 需要網址" "--server needs an address"
        server=$2
        shift 2
        ;;
      --server=*)
        server=${1#*=}
        shift
        ;;
      *) fail "不支援的參數：$1" "Unknown option: $1" ;;
    esac
  done

  [ "$(uname -s)" = Linux ] || fail "這個安裝程式只支援 Linux。" "This installer only supports Linux."
  [ "$(id -u)" = 0 ] || fail "請用 sudo 執行。" "Please run this with sudo."
  [ -d /run/systemd/system ] ||
    fail "需要使用 systemd 的 Linux。" "A Linux system running systemd is required."
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "不支援的處理器：$(uname -m)" "Unsupported processor: $(uname -m)" ;;
  esac
  if command -v apt-get >/dev/null; then
    manager=apt type=deb
  elif command -v dnf >/dev/null; then
    manager=dnf type=rpm
  elif command -v zypper >/dev/null; then
    manager=zypper type=rpm
  else
    fail "找不到 apt、dnf 或 zypper。" "apt, dnf or zypper is required."
  fi

  file=SkyLab-Connect-linux-$arch.$type
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' INT TERM
  chmod 755 "$work" # apt 以 _apt 帳號讀取套件檔
  say "下載 $file…" "Downloading $file…"
  for name in SHA256SUMS.txt "$file"; do
    curl -fsSL --retry 3 -o "$work/$name" "$base/$name" ||
      fail "下載失敗：$base/$name" "Download failed: $base/$name"
  done
  (cd "$work" && grep "[ *]$file\$" SHA256SUMS.txt | sha256sum -c - >/dev/null 2>&1) ||
    fail "$file 的檢查碼不符，已停止安裝。" "Checksum mismatch for $file; nothing was installed."

  say "安裝中…" "Installing…"
  # stdin 是這支腳本本身，不能讓套件管理程式讀走
  case "$manager" in
    apt)
      apt-get update -qq </dev/null || true
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$work/$file" </dev/null
      ;;
    dnf) dnf install -y -q "$work/$file" </dev/null ;;
    zypper) zypper --non-interactive --quiet install --allow-unsigned-rpm "$work/$file" </dev/null ;;
  esac

  # 讓執行 sudo 的人之後不必 sudo 就能使用
  user=${SUDO_USER:-}
  if [ -n "$user" ] && [ "$user" != root ]; then
    usermod -aG skylab-connect "$user"
  fi

  tries=0
  until [ -S /run/skylab-connect/skylab.sock ]; do
    tries=$((tries + 1))
    [ "$tries" -le 20 ] ||
      fail "背景服務沒有啟動，請執行 systemctl status skylab-connect 查看。" \
        "The background service did not start; see: systemctl status skylab-connect"
    sleep 1
  done
  if [ -n "$server" ]; then
    skylab config server "$server" </dev/null
  fi

  say "安裝完成。" "Installed."
  if [ -n "$server" ] || [ -n "$(skylab config server </dev/null)" ]; then
    say "下一步：skylab up" "Next: skylab up"
  else
    say "下一步：skylab up --server <學校平台網址>" "Next: skylab up --server <your school's SkyLab address>"
  fi
}

main "$@"
