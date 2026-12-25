import { repository } from "../../package.json";

/** 安裝與更新用同一個指令：重跑一次就會升級到最新版 */
export const INSTALL_COMMAND = `curl -fsSL ${repository.url.replace(/\.git$/, "")}/releases/latest/download/install.sh | sudo sh`;
