/** electron-log 的替身：同一套 API，改用它的 Node 版並把記錄檔放進服務的資料目錄 */
import log from "electron-log/node";
import path from "path";
import { stateDirectory } from "./paths";

export type { LevelOption } from "electron-log";

log.transports.file.setAppName("SkyLab Connect");
log.transports.file.resolvePathFn = () =>
  path.join(stateDirectory(), "logs", "main.log");
// journald 會自己加時間，也不需要顏色
log.transports.console.format = "[{level}] {text}";
log.transports.console.useStyles = false;

export default log;
