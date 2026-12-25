import path from "path";

/** systemd 依 StateDirectory／RuntimeDirectory 建好目錄並帶入環境變數；開發與測試可自行指定 */
export const stateDirectory = () =>
  process.env.STATE_DIRECTORY || "/var/lib/skylab-connect";

const runtimeDirectory = () =>
  process.env.RUNTIME_DIRECTORY || "/run/skylab-connect";

export const socketPath = () => path.join(runtimeDirectory(), "skylab.sock");

export const DEFAULT_WEB_PORT = 3345;
/** 套件把群組與服務帳號取同一個名字；群組成員不必 sudo 就能用 CLI */
export const SERVICE_GROUP = "skylab-connect";
