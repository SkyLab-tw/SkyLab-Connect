import fs from "fs";
import path from "path";
import BeanFactory from "../../electron/core/BeanFactory";
import GlobalConstant from "../../electron/core/GlobalConstant";
import { listeners } from "../../electron/core/IpcRouter";
import Logger from "../../electron/core/Logger";
import registerBeans from "../../electron/core/registerBeans";
import SettingsService from "../../electron/service/SettingsService";
import WireGuardTunnelService from "../../electron/service/WireGuardTunnelService";
import { version } from "../../package.json";
import { DEFAULT_WEB_PORT, socketPath, stateDirectory } from "../runtime/paths";
import ConnectionKeeper from "./ConnectionKeeper";
import HttpApi from "./HttpApi";
import IpcDispatcher from "./IpcDispatcher";
import WebSessions from "./WebSessions";

/** 停止服務時撤銷 Gateway 授權的時限；逾時就先結束，授權會自行到期 */
const SHUTDOWN_TIMEOUT_MS = 10_000;

const webPort = (): number => {
  const port = Number(process.env.SKYLAB_WEB_PORT || DEFAULT_WEB_PORT);
  if (Number.isInteger(port) && port >= 0 && port <= 65535) return port;
  throw new Error("SKYLAB_WEB_PORT must be a port number");
};

const main = async () => {
  // 資料目錄含登入憑證與私鑰：之後建立的檔案一律只有服務帳號能讀
  process.umask(0o077);
  // 桌面版每秒更新畫面；長期執行的服務不必每秒查詢，操作完成時另外會立即推送
  GlobalConstant.TUNNEL_STATUS_POLL_INTERVAL_MS = 5000;
  const firstRun = !fs.existsSync(
    path.join(stateDirectory(), "db", "settings-v2.db")
  );
  Logger.info("skylabd", `SkyLab Connect v${version} starting`);

  registerBeans();
  const settings: SettingsService = BeanFactory.getBean("settingsService");
  const tunnel: WireGuardTunnelService = BeanFactory.getBean(
    "wireGuardTunnelService"
  );
  // 安裝背景服務就是為了長期連線：第一次啟動時預設開機自動連線，之後照使用者的設定
  if (firstRun) await settings.save({ launchAtStartup: true });

  const keeper = new ConnectionKeeper(tunnel, settings);
  const api = new HttpApi(
    () => dispatcher,
    new WebSessions(),
    path.join(__dirname, "web")
  );
  const dispatcher = new IpcDispatcher(keeper, (channel, payload) =>
    api.broadcast(channel, payload)
  );

  await tunnel
    .cleanupOrphanedTunnel()
    .catch(error => Logger.error("skylabd.cleanup", error));
  await api.listenSocket(socketPath());
  await api.listenWeb(webPort());
  tunnel.watchTunnel({ channel: listeners.watchTunnel.channel, args: [] });
  await keeper.start();
  Logger.info("skylabd", "Ready");

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    Logger.info("skylabd", "Stopping");
    keeper.stop();
    if (tunnel.lastStartTime === -1) process.exit(0);
    const timeout = setTimeout(() => process.exit(0), SHUTDOWN_TIMEOUT_MS);
    await tunnel
      .stopTunnel()
      .catch(error => Logger.error("skylabd.stopTunnel", error));
    clearTimeout(timeout);
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
};

process.on("unhandledRejection", error =>
  Logger.error("skylabd.unhandledRejection", error as Error)
);
main().catch(error => {
  Logger.error("skylabd", error);
  process.exit(1); // systemd 會重新啟動
});
