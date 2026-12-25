/**
 * 背景服務版的 electron 替身：建置時把 "electron" 指到這裡（scripts/build-linux.mjs），
 * electron/ 底下的 service 與 controller 不必改就能在純 Node 執行。
 * 只實作它們實際用到的 API；桌面專屬的動作改成通知背景服務或記錄。
 */
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { EventEmitter } from "events";
import fs from "fs";
import path from "path";
import { version } from "../../package.json";
import { stateDirectory } from "./paths";

export const app = {
  isPackaged: true,
  getName: () => "SkyLab Connect",
  getVersion: () => version,
  getAppPath: () => __dirname,
  getPath: (name: string) =>
    name === "logs" ? path.join(stateDirectory(), "logs") : stateDirectory(),
  // 開機自動連線由背景服務讀設定決定（ConnectionKeeper），不必登記到作業系統
  setLoginItemSettings: () => undefined,
  relaunch: () => undefined,
  quit: () => undefined
};

type OpenExternal = (url: string) => void;
let openExternal: OpenExternal = () => undefined;
/** 登入流程會「開瀏覽器」；背景服務沒有瀏覽器，改把網址交給 CLI 與網頁 */
export const onOpenExternal = (handler: OpenExternal) => {
  openExternal = handler;
};
export const shell = {
  openExternal: async (url: string) => openExternal(url),
  openPath: async () => "Not available in the background service"
};

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/**
 * 無桌面環境沒有系統金鑰圈：用只有服務帳號可讀的金鑰檔加密。
 * 擋得住單獨外流的設定檔或備份，擋不住這台主機的 root。
 */
const secretKey = (): Buffer => {
  const file = path.join(stateDirectory(), "secret.key");
  try {
    const key = fs.readFileSync(file);
    if (key.length === KEY_BYTES) return key;
    throw new Error("The secret key file is invalid");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const key = randomBytes(KEY_BYTES);
  fs.writeFileSync(file, key, { mode: 0o600, flag: "wx" });
  return key;
};
export const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string): Buffer => {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
    const body = Buffer.concat([cipher.update(value, "utf-8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  },
  decryptString: (value: Buffer): string => {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      secretKey(),
      value.subarray(0, IV_BYTES)
    );
    decipher.setAuthTag(value.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(value.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final()
    ]).toString("utf-8");
  }
};

/** electron.net 的 ClientRequest：用 fetch 實作，跟 Chromium 一樣會跟隨轉址並支援 proxy */
class ClientRequest extends EventEmitter {
  private readonly _headers: Record<string, string> = {};
  private readonly _abort = new AbortController();
  private _body: string | undefined;

  constructor(private readonly _options: { method: string; url: string }) {
    super();
  }

  setHeader(name: string, value: string) {
    this._headers[name] = value;
  }

  write(chunk: string) {
    this._body = (this._body ?? "") + chunk;
  }

  abort() {
    this._abort.abort();
  }

  end() {
    void this._send();
  }

  private async _send() {
    try {
      const reply = await fetch(this._options.url, {
        method: this._options.method,
        headers: this._headers,
        body: this._body,
        signal: this._abort.signal
      });
      const body = Buffer.from(await reply.arrayBuffer());
      const response = Object.assign(new EventEmitter(), {
        statusCode: reply.status
      });
      this.emit("response", response);
      response.emit("data", body);
      response.emit("end");
    } catch (error) {
      if (this._abort.signal.aborted) return;
      // fetch 的訊息只有 "fetch failed"，真正原因在 cause
      const cause = (error as Error).cause;
      this.emit("error", cause instanceof Error ? cause : (error as Error));
    }
  }
}
export const net = {
  request: (options: { method: string; url: string }) =>
    new ClientRequest(options)
};

/** 桌面通知：背景服務會自動重連，狀態由 CLI 與網頁顯示 */
export class Notification {
  show() {}
}
export const BrowserWindow = {};
