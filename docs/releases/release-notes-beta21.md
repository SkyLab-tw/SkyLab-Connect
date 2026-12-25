SkyLab Connect Windows x64／macOS／Linux beta.21

- 新增 Linux 版，有沒有桌面都能用，支援 Debian、Ubuntu、Fedora、RHEL 系列與 openSUSE（x86_64、arm64，需要 systemd）。安裝與升級是同一個指令：

  ```bash
  curl -fsSL https://github.com/SkyLab-tw/SkyLab-Connect/releases/latest/download/install.sh | sudo sh
  ```

- 安裝後執行 `skylab up --server <學校 SkyLab 平台網址>`，用任何裝置的瀏覽器登入並核准一次即可。之後由背景服務維持連線：開機自動連上、斷線自動重連、授權到期前自動續約。連續關機超過 7 天需要重新登入。
- `skylab web` 可以用瀏覽器開啟跟桌面版相同的畫面，登入、連線與設定會跟指令即時同步。畫面只在本機提供，從遠端開啟時請照顯示的 SSH 轉發指令操作。其他指令見 `skylab help`。
- 主機原有網路跟虛擬機網段重疊時，Linux 版會拒絕連線並說明原因，避免主機斷網。
- Windows 與 macOS：連線授權在伺服器端失效時，改為明確顯示授權已到期。
- 更新 `vue-i18n` 與建置工具，修正已知的安全性漏洞。

本版延續 beta.20 的其他功能。Windows 下載安裝版 `SkyLab-Connect-Setup.exe`，或使用免安裝版 `SkyLab-Connect-Portable.exe`；macOS 下載 `SkyLab-Connect-mac-universal.dmg`；Linux 建議使用上面的安裝指令，也可以自行下載 deb 或 rpm。

SkyLab Connect 採 AGPL-3.0 授權；對應原始碼與建置方式附於 `SkyLab-Connect-Source-v0.2.0-beta.21.zip`。發行檔延續現有的未簽章建置方式；Windows 內附的 WireGuard 安裝程式維持上游簽章，macOS 內附的 WireGuard 執行檔授權見 `vendor/wireguard-mac/THIRD_PARTY_NOTICES.txt`，Linux 內附的 Node.js 授權見 `/usr/share/doc/skylab-connect/LICENSE.node`。

對應原始碼：[發行附件 ZIP](https://github.com/SkyLab-tw/SkyLab-Connect/releases/download/v0.2.0-beta.21/SkyLab-Connect-Source-v0.2.0-beta.21.zip)。
