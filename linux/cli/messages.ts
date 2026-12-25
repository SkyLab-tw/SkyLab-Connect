import enUS from "../../src/lang/en-US";
import ja from "../../src/lang/ja";
import zhTW from "../../src/lang/zh-TW";

const zh = {
  usage: `SkyLab Connect — 從終端機連線到 SkyLab 虛擬機

用法：skylab <指令> [選項]

  up [--server <網址>]     登入（需要時）並建立連線，之後自動維持
  down                     中斷連線
  status [--json]          顯示連線狀態
  list [--json]            列出可用的機器
  ssh <機器> [-l <帳號>] [-- <ssh 參數>]
                           用 SSH 登入機器（名稱或 VMID）
  rdp <機器>               開啟遠端桌面；沒有桌面時顯示轉發指令
  extend <機器>            延長使用時間
  web [--no-open]          開啟網頁介面
  web --revoke             登出所有瀏覽器
  config [<項目> [<值>]]   查看或修改設定：server、language、autostart
  update                   檢查更新
  logs                     查看背景服務記錄
  doctor                   檢查安裝與連線環境
  logout                   中斷連線並登出
  version                  顯示版本`,
  unknownCommand: "沒有這個指令：{name}。執行 skylab help 查看用法。",
  invalidArguments: "參數不正確：{detail}。執行 skylab help 查看用法。",
  permission:
    "沒有權限控制 SkyLab Connect。請改用 sudo skylab，或把帳號加入群組：sudo usermod -aG skylab-connect $USER",
  support:
    "若持續發生，請執行 skylab doctor 與 skylab logs，把結果交給管理員。",
  askServer: "學校 SkyLab 平台的網址：",
  needServer:
    "還沒設定學校平台網址，請加上 --server，例如 skylab up --server school.skylab-tw.com",
  loginOpen:
    "請用任何裝置的瀏覽器開啟下面的網址，登入並核准（{minutes} 分鐘內有效）：",
  loginWaiting: "等待核准中…（按 Ctrl+C 取消）",
  loginDone: "登入成功。",
  loginCancelled: "登入已取消。",
  connecting: "正在建立安全連線…",
  connected: "已連線。",
  disconnected: "已中斷連線。",
  loggedOut: "已登出。",
  stateConnected: "已連線",
  stateWaiting: "通道已啟動，等待伺服器回應",
  stateRetrying: "連線中斷，正在自動重試",
  stateNeedLogin: "需要重新登入，請執行 skylab up",
  stateStopped: "未連線",
  labelState: "狀態",
  labelServer: "平台",
  labelInterface: "介面",
  labelHandshake: "最後回應",
  labelMachines: "可連線機器",
  labelError: "原因",
  columns: ["VMID", "名稱", "狀態", "位址", "可用連線"],
  noMachines: "目前沒有任何虛擬機，請至 SkyLab 網頁申請。",
  machineNotFound: "找不到機器：{name}。執行 skylab list 查看清單。",
  machineAmbiguous: "有多台機器符合「{name}」，請改用 VMID：{matches}",
  machineUnavailable: "{name} 目前沒有可用的 {service} 連線。",
  notConnected: "尚未連線，請先執行 skylab up。",
  askUsername: "{name} 的登入帳號：",
  needUsername: "請用 -l 指定 {name} 的登入帳號。",
  rdpForward:
    "在你的電腦執行下面的指令並保持開啟，再用遠端桌面連到 localhost:{port}：",
  rdpDirect: "請用遠端桌面軟體連到：{target}",
  addressHint:
    "（主機位址若不是你平常登入用的，例如雲端主機的內網 IP，請換成平常用的位址。）",
  webLink: "在瀏覽器開啟（連結只能用一次，10 分鐘內有效）：",
  webForward: "先在你的電腦執行下面的指令並保持開啟：",
  webUnavailable:
    "網頁介面沒有啟動：{error}。可在 /etc/default/skylab-connect 設定 SKYLAB_WEB_PORT 後重新啟動服務。",
  webRevoked: "已登出所有瀏覽器。",
  extended: "已延長 {minutes} 分鐘，預計關機時間 {time}。",
  warnAutoStop:
    "VM {vmid} 將在約 {minutes} 分鐘後自動關機，可用 skylab extend {vmid} 延長。",
  warnExpiry: "VM {vmid} 將在約 {hours} 小時後到期並停用，請及早備份。",
  saved: "已儲存。",
  confirmServer: "變更平台網址會先登出並中斷目前的連線，之後需要重新登入。",
  updateLatest: "目前已是最新版（{version}）。",
  updateAvailable: "有新版本 {latest}（目前 {version}），執行下面的指令更新：",
  updateFailed: "暫時無法檢查更新，請稍後再試。",
  configKeys:
    "可用的項目：server、language（zh-TW／en-US／ja）、autostart（on／off）",
  doctor: {
    service: "背景服務",
    version: "服務與指令版本一致",
    wireguard: "核心支援 WireGuard",
    tools: "ip 與 wg 指令",
    server: "已設定平台網址",
    login: "已登入",
    tunnel: "安全連線",
    web: "網頁介面"
  },
  errors: {
    B1001: "登入狀態已過期，請執行 skylab up 重新登入。",
    B1002: "等候太久沒有完成登入，請再執行一次 skylab up。",
    B1006: "找不到 ip 或 wg 指令，請安裝 wireguard-tools 與 iproute2。",
    B1013: "安全連線的授權已到期，背景會自動重新連線。",
    B1014: "偵測到上次留下的安全連線，請執行 skylab up 重新建立。",
    B1015: "伺服器的網路設定已更新，背景會自動重新套用。",
    B1017:
      "連不到 SkyLab 伺服器，請確認網路連線與平台網址（skylab config server）。",
    B1021: "還沒設定學校平台網址，請執行 skylab up --server <網址>。",
    B1024:
      "背景服務沒有回應，請執行 sudo systemctl status skylab-connect 查看。"
  }
};

const en: typeof zh = {
  usage: `SkyLab Connect — reach your SkyLab machines from the terminal

Usage: skylab <command> [options]

  up [--server <url>]      Sign in if needed, connect and stay connected
  down                     Disconnect
  status [--json]          Show the connection status
  list [--json]            List your machines
  ssh <machine> [-l <user>] [-- <ssh arguments>]
                           Open SSH to a machine (name or VMID)
  rdp <machine>            Open remote desktop, or print a forwarding command
  extend <machine>         Extend the usage time
  web [--no-open]          Open the web interface
  web --revoke             Sign out every browser
  config [<key> [<value>]] Show or change settings: server, language, autostart
  update                   Check for updates
  logs                     Show the background service log
  doctor                   Check the installation and connection
  logout                   Disconnect and sign out
  version                  Show the version`,
  unknownCommand: "Unknown command: {name}. Run skylab help for usage.",
  invalidArguments: "Invalid arguments: {detail}. Run skylab help for usage.",
  permission:
    "You are not allowed to control SkyLab Connect. Use sudo skylab, or join the group: sudo usermod -aG skylab-connect $USER",
  support:
    "If this keeps happening, run skylab doctor and skylab logs and send the output to your administrator.",
  askServer: "URL of your school's SkyLab platform: ",
  needServer:
    "The school platform URL is not set. Add --server, for example: skylab up --server school.skylab-tw.com",
  loginOpen:
    "Open this URL in a browser on any device, sign in and approve (valid for {minutes} minutes):",
  loginWaiting: "Waiting for approval… (press Ctrl+C to cancel)",
  loginDone: "Signed in.",
  loginCancelled: "Sign-in was cancelled.",
  connecting: "Connecting…",
  connected: "Connected.",
  disconnected: "Disconnected.",
  loggedOut: "Signed out.",
  stateConnected: "Connected",
  stateWaiting: "Tunnel is up, waiting for the server",
  stateRetrying: "Connection lost, retrying automatically",
  stateNeedLogin: "Sign-in required, run skylab up",
  stateStopped: "Not connected",
  labelState: "Status",
  labelServer: "Platform",
  labelInterface: "Interface",
  labelHandshake: "Last response",
  labelMachines: "Reachable machines",
  labelError: "Reason",
  columns: ["VMID", "NAME", "STATUS", "ADDRESS", "SERVICES"],
  noMachines: "You have no machines yet. Request one on the SkyLab website.",
  machineNotFound: "No such machine: {name}. Run skylab list to see them.",
  machineAmbiguous:
    'Several machines match "{name}". Use the VMID instead: {matches}',
  machineUnavailable: "{name} has no {service} connection available right now.",
  notConnected: "Not connected. Run skylab up first.",
  askUsername: "Login user for {name}: ",
  needUsername: "Use -l to give the login user for {name}.",
  rdpForward:
    "Run this on your own computer and keep it open, then connect remote desktop to localhost:{port}:",
  rdpDirect: "Connect your remote desktop client to: {target}",
  addressHint:
    "(If the host address is not the one you normally use, such as a cloud host's private IP, replace it with your usual address.)",
  webLink: "Open in your browser (single use, valid for 10 minutes):",
  webForward: "First run this on your own computer and keep it open:",
  webUnavailable:
    "The web interface is not running: {error}. Set SKYLAB_WEB_PORT in /etc/default/skylab-connect and restart the service.",
  webRevoked: "Signed out every browser.",
  extended:
    "Extended by {minutes} minutes; shutdown is now planned for {time}.",
  warnAutoStop:
    "VM {vmid} shuts down in about {minutes} minutes. Run skylab extend {vmid} to keep it.",
  warnExpiry:
    "VM {vmid} expires in about {hours} hours and will be disabled. Back up your data.",
  saved: "Saved.",
  confirmServer:
    "Changing the platform URL signs you out and disconnects first; you will need to sign in again.",
  updateLatest: "You have the latest version ({version}).",
  updateAvailable:
    "Version {latest} is available (current: {version}). Update with:",
  updateFailed: "Could not check for updates. Try again later.",
  configKeys:
    "Available keys: server, language (zh-TW, en-US, ja), autostart (on, off)",
  doctor: {
    service: "Background service",
    version: "Service and command versions match",
    wireguard: "Kernel WireGuard support",
    tools: "ip and wg commands",
    server: "Platform URL set",
    login: "Signed in",
    tunnel: "Secure connection",
    web: "Web interface"
  },
  errors: {
    B1001: "Your sign-in has expired. Run skylab up to sign in again.",
    B1002: "Sign-in took too long. Run skylab up again.",
    B1006:
      "The ip or wg command is missing. Install wireguard-tools and iproute2.",
    B1013: "The connection lease expired; reconnecting in the background.",
    B1014: "A connection from an earlier run was found. Run skylab up again.",
    B1015:
      "The server's network settings changed; reapplying in the background.",
    B1017:
      "Could not reach the SkyLab server. Check the network and the platform URL (skylab config server).",
    B1021: "The school platform URL is not set. Run skylab up --server <url>.",
    B1024:
      "The background service is not responding. Check: sudo systemctl status skylab-connect"
  }
};

const jp: typeof zh = {
  usage: `SkyLab Connect — ターミナルから SkyLab の仮想マシンに接続

使い方：skylab <コマンド> [オプション]

  up [--server <URL>]      必要ならログインし、接続を確立して維持します
  down                     切断します
  status [--json]          接続状態を表示します
  list [--json]            マシンの一覧を表示します
  ssh <マシン> [-l <ユーザー>] [-- <ssh の引数>]
                           SSH でログインします（名前または VMID）
  rdp <マシン>             リモートデスクトップを開くか、転送コマンドを表示します
  extend <マシン>          利用時間を延長します
  web [--no-open]          Web 画面を開きます
  web --revoke             すべてのブラウザーをログアウトします
  config [<項目> [<値>]]   設定の表示と変更：server、language、autostart
  update                   更新を確認します
  logs                     バックグラウンドサービスのログを表示します
  doctor                   インストールと接続環境を確認します
  logout                   切断してログアウトします
  version                  バージョンを表示します`,
  unknownCommand:
    "コマンドがありません：{name}。skylab help で使い方を確認してください。",
  invalidArguments:
    "引数が正しくありません：{detail}。skylab help で使い方を確認してください。",
  permission:
    "SkyLab Connect を操作する権限がありません。sudo skylab を使うか、グループに追加してください：sudo usermod -aG skylab-connect $USER",
  support:
    "解決しない場合は skylab doctor と skylab logs の結果を管理者に送ってください。",
  askServer: "学校の SkyLab プラットフォームの URL：",
  needServer:
    "学校のプラットフォーム URL が未設定です。--server を付けてください。例：skylab up --server school.skylab-tw.com",
  loginOpen:
    "任意の端末のブラウザーで次の URL を開き、ログインして承認してください（{minutes} 分間有効）：",
  loginWaiting: "承認を待っています…（Ctrl+C で中止）",
  loginDone: "ログインしました。",
  loginCancelled: "ログインを中止しました。",
  connecting: "安全な接続を確立しています…",
  connected: "接続しました。",
  disconnected: "切断しました。",
  loggedOut: "ログアウトしました。",
  stateConnected: "接続済み",
  stateWaiting: "トンネルは起動済み、サーバーの応答待ち",
  stateRetrying: "接続が切れました。自動で再試行しています",
  stateNeedLogin: "再ログインが必要です。skylab up を実行してください",
  stateStopped: "未接続",
  labelState: "状態",
  labelServer: "プラットフォーム",
  labelInterface: "インターフェース",
  labelHandshake: "最終応答",
  labelMachines: "接続できるマシン",
  labelError: "理由",
  columns: ["VMID", "名前", "状態", "アドレス", "接続方法"],
  noMachines:
    "仮想マシンがありません。SkyLab の Web サイトから申請してください。",
  machineNotFound:
    "マシンが見つかりません：{name}。skylab list で一覧を確認してください。",
  machineAmbiguous:
    "「{name}」に一致するマシンが複数あります。VMID を指定してください：{matches}",
  machineUnavailable: "{name} は現在 {service} で接続できません。",
  notConnected: "未接続です。先に skylab up を実行してください。",
  askUsername: "{name} のログインユーザー：",
  needUsername: "-l で {name} のログインユーザーを指定してください。",
  rdpForward:
    "手元のパソコンで次のコマンドを実行したまま、リモートデスクトップで localhost:{port} に接続してください：",
  rdpDirect: "リモートデスクトップの接続先：{target}",
  addressHint:
    "（ホストのアドレスが普段のログイン先と違う場合は、普段使うアドレスに置き換えてください。）",
  webLink: "ブラウザーで開いてください（1 回限り、10 分間有効）：",
  webForward: "先に手元のパソコンで次のコマンドを実行し、開いたままにします：",
  webUnavailable:
    "Web 画面が起動していません：{error}。/etc/default/skylab-connect に SKYLAB_WEB_PORT を設定し、サービスを再起動してください。",
  webRevoked: "すべてのブラウザーをログアウトしました。",
  extended: "{minutes} 分延長しました。停止予定は {time} です。",
  warnAutoStop:
    "VM {vmid} は約 {minutes} 分後に自動停止します。skylab extend {vmid} で延長できます。",
  warnExpiry:
    "VM {vmid} は約 {hours} 時間後に期限切れになり停止します。早めにバックアップしてください。",
  saved: "保存しました。",
  confirmServer:
    "プラットフォーム URL を変更すると、ログアウトと切断を行います。再ログインが必要です。",
  updateLatest: "最新バージョンです（{version}）。",
  updateAvailable:
    "新しいバージョン {latest} があります（現在 {version}）。次のコマンドで更新できます：",
  updateFailed: "更新を確認できません。しばらくしてから再試行してください。",
  configKeys:
    "設定項目：server、language（zh-TW／en-US／ja）、autostart（on／off）",
  doctor: {
    service: "バックグラウンドサービス",
    version: "サービスとコマンドのバージョン一致",
    wireguard: "カーネルの WireGuard 対応",
    tools: "ip と wg コマンド",
    server: "プラットフォーム URL の設定",
    login: "ログイン済み",
    tunnel: "安全な接続",
    web: "Web 画面"
  },
  errors: {
    B1001:
      "ログインの有効期限が切れました。skylab up で再ログインしてください。",
    B1002:
      "時間内にログインが完了しませんでした。もう一度 skylab up を実行してください。",
    B1006:
      "ip または wg コマンドがありません。wireguard-tools と iproute2 をインストールしてください。",
    B1013: "接続の有効期限が切れました。自動で再接続します。",
    B1014: "以前の接続が残っています。skylab up を実行してください。",
    B1015: "サーバーのネットワーク設定が変わりました。自動で再適用します。",
    B1017:
      "SkyLab サーバーに接続できません。ネットワークとプラットフォーム URL（skylab config server）を確認してください。",
    B1021:
      "学校のプラットフォーム URL が未設定です。skylab up --server <URL> を実行してください。",
    B1024:
      "バックグラウンドサービスが応答しません。sudo systemctl status skylab-connect で確認してください。"
  }
};

const LANGUAGES = {
  "zh-TW": { cli: zh, app: zhTW },
  ja: { cli: jp, app: ja },
  "en-US": { cli: en, app: enUS }
};

/** 依終端機語系選語言；C／POSIX 等沒有語言資訊的語系用英文，避免無法顯示的字 */
const locale =
  process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "";
const { cli, app } =
  LANGUAGES[
    /^zh/i.test(locale) ? "zh-TW" : /^ja/i.test(locale) ? "ja" : "en-US"
  ];

export const text = cli;
export const resourceStatus = (status: string): string =>
  (app.resources.status as Record<string, string>)[status] ??
  app.resources.status.unknown;

export const format = (
  template: string,
  values: Record<string, string | number>
): string =>
  template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

/** 錯誤碼 → 說明。預設沿用畫面的文案，提到畫面按鈕的幾則換成對應指令 */
export const describeError = (bizCode: string): string => {
  const cliErrors: Record<string, string> = cli.errors;
  const appErrors: Record<string, string> = app.errors;
  return (cliErrors[bizCode] ?? appErrors[bizCode] ?? appErrors.B1000).replace(
    "@:errors.support",
    cli.support
  );
};
