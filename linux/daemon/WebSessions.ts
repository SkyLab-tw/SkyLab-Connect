import { createHash, randomBytes } from "crypto";
import fs from "fs";
import path from "path";
import { stateDirectory } from "../runtime/paths";

const LOGIN_TOKEN_TTL_MS = 10 * 60_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
const SESSION_RENEW_MS = 24 * 60 * 60_000;
const MAX_SESSIONS = 50;

/** 使用者從哪個 SSH 登入位址過來；網頁據此組出可直接貼上的跳板指令 */
const JUMP_PATTERN = /^[a-z0-9._-]+@(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d+)?$/i;

export type WebSession = { hash: string; expiresAt: number; jump: string };
type Stored = { id: string; sessions: WebSession[] };

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/**
 * 網頁的登入狀態。CLI 產生只能用一次的連結，換成長效 cookie；
 * 磁碟只存雜湊，服務重啟後已登入的瀏覽器不用重來。
 */
class WebSessions {
  private readonly _file = path.join(stateDirectory(), "web-sessions.json");
  private readonly _tokens = new Map<string, WebSession>();
  private _stored: Stored;

  constructor() {
    try {
      this._stored = JSON.parse(fs.readFileSync(this._file, "utf-8"));
    } catch {
      this._stored = { id: randomBytes(4).toString("hex"), sessions: [] };
      this._save();
    }
  }

  /** cookie 不分連接埠：同一台電腦轉發多台主機時，用各自的名稱才不會互相蓋掉 */
  get cookieName(): string {
    return `skylab_session_${this._stored.id}`;
  }

  createLoginToken(jump: unknown): string {
    const now = Date.now();
    for (const [hash, entry] of this._tokens) {
      if (entry.expiresAt <= now) this._tokens.delete(hash);
    }
    const token = randomBytes(32).toString("base64url");
    const hash = digest(token);
    this._tokens.set(hash, {
      hash,
      expiresAt: now + LOGIN_TOKEN_TTL_MS,
      jump: typeof jump === "string" && JUMP_PATTERN.test(jump) ? jump : ""
    });
    return token;
  }

  /** 一次性連結換成工作階段；回傳要放進 cookie 的值 */
  redeem(token: string): string | null {
    const hash = digest(token);
    const entry = this._tokens.get(hash);
    this._tokens.delete(hash);
    if (!entry || entry.expiresAt <= Date.now()) return null;
    const id = randomBytes(32).toString("base64url");
    this._stored.sessions = [
      ...this._stored.sessions.filter(item => item.expiresAt > Date.now()),
      {
        hash: digest(id),
        expiresAt: Date.now() + SESSION_TTL_MS,
        jump: entry.jump
      }
    ].slice(-MAX_SESSIONS);
    this._save();
    return id;
  }

  /** 找出 cookie 對應的工作階段；持續使用就一直有效（一天最多寫一次檔） */
  find(cookieHeader: string | undefined): WebSession | null {
    const prefix = `${this.cookieName}=`;
    const value = (cookieHeader ?? "")
      .split(/;\s*/)
      .find(item => item.startsWith(prefix))
      ?.slice(prefix.length);
    if (!value) return null;
    const hash = digest(value);
    const now = Date.now();
    const session = this._stored.sessions.find(
      item => item.hash === hash && item.expiresAt > now
    );
    if (!session) return null;
    if (session.expiresAt - now < SESSION_TTL_MS - SESSION_RENEW_MS) {
      session.expiresAt = now + SESSION_TTL_MS;
      this._save();
    }
    return session;
  }

  cookie(id: string): string {
    // 瀏覽器端的期限交給伺服器判斷，這裡給上限即可（Chrome 最長 400 天）
    return `${this.cookieName}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000`;
  }

  clear(): void {
    this._tokens.clear();
    this._stored.sessions = [];
    this._save();
  }

  private _save() {
    const temporary = `${this._file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this._stored), { mode: 0o600 });
    fs.renameSync(temporary, this._file);
  }
}

export default WebSessions;
