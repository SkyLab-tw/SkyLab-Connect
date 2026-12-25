import fs from "fs";
import path from "path";
import { ResponseCode, bizCodeOf } from "../../electron/core/BusinessError";
import Logger from "../../electron/core/Logger";
import SettingsService from "../../electron/service/SettingsService";
import WireGuardTunnelService from "../../electron/service/WireGuardTunnelService";
import { stateDirectory } from "../runtime/paths";

const CHECK_INTERVAL_MS = 5_000;
/** 兩次檢查隔這麼久，代表主機剛從睡眠恢復 */
const RESUME_GAP_MS = 60_000;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** 通道開著卻一直沒有連線證據（例如 Gateway 換了位址）：隔多久重建一次 */
const STALE_BASE_MS = 5 * 60_000;
const STALE_MAX_MS = 30 * 60_000;

const bootId = (): string => {
  try {
    return fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf-8").trim();
  } catch {
    return "";
  }
};

/**
 * 讓連線長期維持：桌面版授權到期或設定變更時會請使用者按「開始連線」，
 * 背景服務沒有人在旁邊，由這裡自動重連。使用者主動中斷或登出後就不再重連。
 */
class ConnectionKeeper {
  private readonly _file = path.join(stateDirectory(), "connection.json");
  private _wanted = false;
  private _timer: NodeJS.Timeout | null = null;
  private _checking = false;
  private _lastCheckAt = 0;
  private _nextAttemptAt = 0;
  private _failures = 0;
  private _staleSince = 0;
  private _staleLimit = STALE_BASE_MS;

  constructor(
    private readonly _tunnel: WireGuardTunnelService,
    private readonly _settings: SettingsService
  ) {}

  get wanted(): boolean {
    return this._wanted;
  }

  /** 服務重啟一律恢復原本的連線；主機重新開機則依「開機自動連線」設定 */
  async start(): Promise<void> {
    const saved = this._read();
    const { launchAtStartup } = await this._settings.get();
    this._wanted =
      saved.wanted && (saved.bootId === bootId() || !!launchAtStartup);
    this._save();
    this._timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    void this.check();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    this._wanted = false; // 只影響這個行程，不寫檔：下次啟動要能恢復
  }

  setWanted(wanted: boolean): void {
    this._wanted = wanted;
    this._failures = 0;
    this._nextAttemptAt = 0;
    this._staleSince = 0;
    this._staleLimit = STALE_BASE_MS;
    this._save();
  }

  async check(): Promise<void> {
    if (this._checking || !this._wanted) return;
    this._checking = true;
    try {
      await this._check();
    } catch (error) {
      this._failures++;
      this._nextAttemptAt =
        Date.now() +
        Math.min(RETRY_BASE_MS * 2 ** (this._failures - 1), RETRY_MAX_MS);
      Logger.warn("ConnectionKeeper.check", (error as Error).message);
    } finally {
      this._checking = false;
    }
  }

  private async _check(): Promise<void> {
    const now = Date.now();
    const resumed =
      this._lastCheckAt > 0 && now - this._lastCheckAt > RESUME_GAP_MS;
    this._lastCheckAt = now;
    if (resumed) await this._tunnel.refreshIfRunning("resume");
    if (now < this._nextAttemptAt) return;
    // 登入失效時重試沒有意義，等使用者重新登入（setWanted 會再觸發）
    const hasLogin =
      (await this._settings.getToken()) ||
      (await this._settings.getRefreshToken());
    if (!hasLogin) return;

    const status = await this._tunnel.getStatus();
    const leaseLost =
      status.leaseRefreshErrorCode === bizCodeOf(ResponseCode.TUNNEL_EXPIRED);
    if (status.running && !status.connectionError && !leaseLost) {
      if (status.connected) {
        this._failures = 0;
        this._staleSince = 0;
        this._staleLimit = STALE_BASE_MS;
        return;
      }
      this._staleSince ||= now;
      if (now - this._staleSince < this._staleLimit) return;
      this._staleSince = 0;
      this._staleLimit = Math.min(this._staleLimit * 2, STALE_MAX_MS);
    }
    Logger.info(
      "ConnectionKeeper.check",
      `Reconnecting (${status.connectionErrorCode ?? status.leaseRefreshErrorCode ?? "no connection"})`
    );
    if (status.running) {
      // 後端連不上時撤銷會失敗，但本機介面已移除，接著重連即可
      await this._tunnel
        .stopTunnel()
        .catch(error => Logger.warn("ConnectionKeeper.stop", error.message));
    }
    // 重建途中使用者可能已按中斷
    if (!this._wanted) return;
    await this._tunnel.startTunnel();
    this._failures = 0;
  }

  private _read(): { wanted: boolean; bootId: string } {
    try {
      const saved = JSON.parse(fs.readFileSync(this._file, "utf-8"));
      return { wanted: saved.wanted === true, bootId: String(saved.bootId) };
    } catch {
      return { wanted: false, bootId: "" };
    }
  }

  private _save() {
    const temporary = `${this._file}.tmp`;
    fs.writeFileSync(
      temporary,
      JSON.stringify({ wanted: this._wanted, bootId: bootId() }),
      { mode: 0o600 }
    );
    fs.renameSync(temporary, this._file);
  }
}

export default ConnectionKeeper;
