# Desktop WireGuard 架構與部署

> [English](./wireguard-desktop-architecture.md) | **繁體中文**

SkyLab Connect 使用 WireGuard 建立桌面端到 Gateway VM 的加密 L3 網路。桌面端取得授權後，直接連到 VM 的實際位址與服務埠。

## 連線流程

1. Desktop Client 在本機產生 X25519 金鑰；私鑰只以 Electron `safeStorage` 加密保存。
2. Client 以登入 token 呼叫 `POST /api/v1/desktop-client/wireguard/connect`，只送出裝置 ID 與公鑰。
3. Backend 從既有 `resources/my` 授權邏輯取得使用者目前可控制、正在執行的 VM。
4. Backend 透過 Gateway 既有的 SSH 管理通道加入 WireGuard peer，並加入限時 nftables ACL。
5. Client 安裝短效 WireGuard tunnel，路由只包含 VM 子網，SSH/RDP 直接連線到 `VM_IP:22` 或 `VM_IP:3389`。
6. 使用者中斷或登出時，Client 移除本機 tunnel，Backend 同步移除 peer 與 ACL。

ACL tuple 為 `client_tunnel_ip . vm_ip . tcp_port`。LXC 僅開 SSH；QEMU VM 開 SSH 與 RDP。ACL 預設八小時到期，Gateway 即使無法收到中斷請求也會自動停止放行資料流。

## Gateway VM

目前配置使用：

- WireGuard interface：`wg0` / `10.250.0.1/16`
- UDP listen port：`51821`（`51820` 保留給 NetBird）
- VM network：`10.10.0.0/16`，由 `eth1` 送出
- SNAT address：`10.10.0.2`
- nftables table：`inet skylab_wg`
- systemd units：`wg-quick@wg0`、`skylab-wg-firewall.service`

在新 Gateway 上先確認介面、位址與 UDP port 沒有衝突，再以 root 執行：

```bash
sudo ./gateway/install.sh
```

這是 Gateway 的唯一安裝入口，會安裝 nginx（Port 轉發與網域反向代理）、WireGuard、nftables ACL 與 SNAT（HTTPS 憑證由管理員自備，不裝 certbot）。Installer 會先將網路、防火牆及服務設定備份到 `/root/skylab-backups/`，不會移除既有 NetBird，也不會清空整份 UFW ruleset。若 `/etc/wireguard/wg0.conf` 不是 SkyLab 管理的檔案，Installer 會拒絕覆寫。

Gateway 上游防火牆或 NAT 還必須將對外的 UDP `51821` 轉送到 Gateway。若 Client 與 Gateway 位於同一個可路由網路，可直接使用 Gateway 的內部位址。

既有 Gateway 請先部署新版 Backend，再從 Gateway 管理頁重新執行安裝。
Backend 在遷移前仍可操作舊 `campus_cloud_wg` 規則；安裝器會保留 WireGuard
金鑰、建立 `skylab_wg` 與 `skylab-wg-firewall.service`，移除舊服務依賴與
規則表，並更新 UFW 中舊名及新名的受管規則。不要只手動改服務或規則表名稱。
套用會重建動態 ACL，需等 Backend 重播授權或讓 APP 重新連線。
UFW 的 IPv4 與 `(v6)` 列，以及不同 VM IP 的 SSH ACL，是不同規則。

## Backend 設定

```dotenv
WIREGUARD_ENDPOINT_HOST=vpn.example.edu      # Client 連得到的 DNS 名稱或公網 IP
WIREGUARD_ENDPOINT_PORT=51821
WIREGUARD_INTERFACE=wg0
WIREGUARD_CLIENT_SUBNET=10.250.0.0/16
WIREGUARD_VM_SUBNET=10.10.0.0/16
WIREGUARD_KEEPALIVE_SECONDS=25
WIREGUARD_SESSION_TTL_SECONDS=28800
```

`WIREGUARD_VM_SUBNET` is a bootstrap fallback. Once IP management is configured,
the platform subnet stored in `SubnetConfig.cidr` is the source of truth for
desktop routes, connection targets, Gateway ACLs, and SNAT installation.

正式環境的 `WIREGUARD_ENDPOINT_HOST` 應填 Client 可以到達的 DNS 名稱或公網 IP，而不是管理用 SSH 位址。部署 Backend 前必須先套用 Alembic migration，建立 `wireguard_peers` table。

## Desktop Client

目前 Windows 版本使用官方 WireGuard for Windows 的 tunnel service。正式 Setup EXE 內含經 SHA-256 與 Authenticode 驗證的官方 MSI，安裝 SkyLab Connect 時會一併安裝；portable EXE 若偵測到系統尚未安裝 WireGuard，會在第一次連線時要求 UAC 並安裝同一份 MSI。因此學生不需要事先另外下載 WireGuard。

WireGuard 是共用的系統網路元件，移除 SkyLab Connect 時不會連帶移除 WireGuard，以免中斷其他應用程式的 tunnel。第三方授權聲明會一起放在 App resources 的 `wireguard/THIRD_PARTY_NOTICES.txt`。

macOS 版本不依賴官方 WireGuard App，而是內附 universal 的 `wireguard-go` 與 `wg`。第一次連線時 App 以系統管理員授權執行打包內的 `skylab-wg-helper.sh install`，把 helper 與兩個執行檔複製到 `/Library/Application Support/SkyLabConnect/wireguard/`（root 擁有），並建立 `/etc/sudoers.d/skylab-connect`，只允許以 `sudo -n` 免密碼執行 helper 的 `check`、`status`、`handshake`、`down` 與 `up`；`install` 不能經由 sudo 執行，避免一般使用者替換 root 會執行的檔案。helper 內容變更時（以 SHA-256 比對）會重新要求授權安裝。tunnel 使用 utun 介面，路由只加入 AllowedIPs 中的網段，不接管預設路由。

Linux 版本沒有 Electron：背景服務 `skylabd` 沿用桌面版的登入、續約與通道程式（`electron/`），由 systemd 以專用帳號 `skylab-connect` 執行，只有 `CAP_NET_ADMIN` 權限，用核心內建的 WireGuard 建立 `skylab0` 介面，路由只加入 AllowedIPs。登入憑證與私鑰以 AES-256-GCM 加密存放在 `/var/lib/skylab-connect`；無桌面主機沒有系統金鑰圈，金鑰檔也在同一個目錄，保護來自目錄權限（只有服務帳號與 root 能讀）。

```text
skylab 指令 ── Unix socket（skylab-connect 群組）──┐
                                                  ├── skylabd ── WireGuard ── Gateway
瀏覽器 ── 127.0.0.1:3345（一次性連結登入）─────────┘
```

網頁介面是同一份桌面版畫面，經 `linux/web/bridge.ts` 把 IPC 換成 HTTP 與 Server-Sent Events，所以指令、所有瀏覽器分頁看到的狀態一致。它只聽 loopback，並檢查 Host、Origin 與登入 cookie；遠端開啟要經 SSH 轉發。背景服務每 5 秒檢查通道，介面消失、授權失效或 Gateway 長時間沒有回應時自動重建。啟動前若 VM 網段跟主機現有位址、路由或進行中的連線重疊就拒絕連線，避免把管理者的 SSH 切斷。

Client 不會把私鑰傳給 Backend，產生 tunnel 設定後也會立即刪除暫存明文設定檔（Linux 直接經 stdin 交給 `wg`，不寫檔）。

## 驗證

Gateway 健康檢查：

```bash
systemctl is-active wg-quick@wg0 skylab-wg-firewall.service
wg show wg0
nft list set inet skylab_wg allowed_tcp
```

連線後應看到一個 peer，以及只屬於該使用者 VM 的限時 ACL。中斷後 peer 與對應 ACL 應立即消失。從 Client 測試時，應直接連 VM IP。
