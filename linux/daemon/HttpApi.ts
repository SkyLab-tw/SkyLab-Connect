import fs from "fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from "http";
import path from "path";
import Logger from "../../electron/core/Logger";
import { version } from "../../package.json";
import { stateDirectory } from "../runtime/paths";
import IpcDispatcher from "./IpcDispatcher";
import WebSessions from "./WebSessions";
import { signedOutPage } from "./signedOutPage";

const MAX_BODY_BYTES = 64 * 1024;
const PING_INTERVAL_MS = 25_000;
/** 前端停止讀取時，累積到這個量就斷線，避免長時間吃記憶體 */
const MAX_PENDING_BYTES = 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

type HttpError = Error & { status?: number };
const httpError = (status: number, message: string): HttpError =>
  Object.assign(new Error(message), { status });

/**
 * CLI 與網頁共用的 HTTP 介面。
 * - Unix socket：由檔案權限把關（root 與服務群組），可另外開立網頁登入連結
 * - 127.0.0.1：本機任何使用者與網頁都連得到，必須有登入 cookie，並擋下跨來源請求
 */
class HttpApi {
  private readonly _clients = new Set<ServerResponse>();
  private _webPort = 0;
  private _webError = "";

  constructor(
    private readonly _dispatcher: () => IpcDispatcher,
    private readonly _sessions: WebSessions,
    private readonly _webRoot: string
  ) {
    setInterval(() => this._write(": ping\n\n"), PING_INTERVAL_MS).unref();
  }

  broadcast(channel: string, payload: unknown): void {
    this._write(`data: ${JSON.stringify({ channel, payload })}\n\n`);
  }

  async listenSocket(file: string): Promise<void> {
    fs.rmSync(file, { force: true });
    const server = this._createServer(true);
    await this._listen(server, () => server.listen(file));
    fs.chmodSync(file, 0o660);
  }

  /** 連接埠被占用時只少了網頁介面，通道與 CLI 照常運作 */
  async listenWeb(port: number): Promise<void> {
    try {
      const server = this._createServer(false);
      await this._listen(server, () => server.listen(port, "127.0.0.1"));
      this._webPort = (server.address() as { port: number }).port;
    } catch (error) {
      this._webError = (error as Error).message;
      Logger.error("HttpApi.listenWeb", error as Error);
    }
  }

  private _listen(server: Server, listen: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.once("listening", () => {
        server.off("error", reject);
        server.on("error", error => Logger.error("HttpApi", error));
        resolve();
      });
      listen();
    });
  }

  private _createServer(trusted: boolean): Server {
    const server = createServer((req, res) => {
      this._handle(req, res, trusted).catch((error: HttpError) => {
        if (!error.status) Logger.error("HttpApi", error);
        if (res.headersSent) res.destroy();
        else this._json(res, error.status ?? 500, { error: error.message });
      });
    });
    // 建立連線可能超過預設時限，等待由前端決定；讀取請求本身仍有時限
    server.setTimeout(0);
    return server;
  }

  private _write(text: string) {
    for (const client of this._clients) {
      if (client.writableLength > MAX_PENDING_BYTES) client.destroy();
      else client.write(text);
    }
  }

  private async _handle(
    req: IncomingMessage,
    res: ServerResponse,
    trusted: boolean
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    let jump = "";
    if (!trusted) {
      this._assertLocalOrigin(req);
      if (req.method === "GET" && url.pathname === "/auth") {
        this._signIn(res, url.searchParams.get("token") ?? "");
        return;
      }
      const session = this._sessions.find(req.headers.cookie);
      if (!session) {
        if (url.pathname.startsWith("/api/")) {
          throw httpError(401, "Sign in with `skylab web`");
        }
        this._send(res, 401, ".html", signedOutPage(req.headers));
        return;
      }
      jump = session.jump;
    }

    switch (`${req.method} ${url.pathname}`) {
      case "POST /api/ipc": {
        const { channel, args } = await this._readJson(req);
        const dispatcher = this._dispatcher();
        if (!dispatcher.has(channel)) throw httpError(404, "Unknown channel");
        this._json(res, 200, await dispatcher.dispatch(channel, args, jump));
        return;
      }
      case "GET /api/events":
        this._subscribe(req, res);
        return;
    }
    if (trusted) {
      switch (`${req.method} ${url.pathname}`) {
        case "GET /api/info":
          this._json(res, 200, {
            version,
            wanted: this._dispatcher().autoReconnect,
            webPort: this._webPort,
            webError: this._webError
          });
          return;
        case "POST /api/web-login": {
          const body = await this._readJson(req);
          const token = this._sessions.createLoginToken(body.jump);
          this._json(res, 200, { path: `/auth?token=${token}` });
          return;
        }
        case "POST /api/web-logout":
          this._sessions.clear();
          this._json(res, 200, {});
          return;
      }
    } else if (req.method === "GET" && !url.pathname.startsWith("/api/")) {
      this._serveFile(res, url.pathname);
      return;
    } else if (req.method === "GET" && url.pathname === "/api/log") {
      this._serveLog(res);
      return;
    }
    throw httpError(404, "Not found");
  }

  /**
   * 網址列必須是本機位址（擋 DNS rebinding）；寫入請求必須來自同一個來源。
   * SameSite cookie 不分連接埠，擋不住同一台電腦上的其他 localhost 網頁，所以要比對 Origin。
   */
  private _assertLocalOrigin(req: IncomingMessage) {
    const host = req.headers.host ?? "";
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) {
      throw httpError(403, "Host is not allowed");
    }
    if (req.method !== "GET" && req.headers.origin !== `http://${host}`) {
      throw httpError(403, "Origin is not allowed");
    }
  }

  private _signIn(res: ServerResponse, token: string) {
    const id = this._sessions.redeem(token);
    if (!id) {
      this._send(res, 401, ".html", signedOutPage(res.req.headers, true));
      return;
    }
    res.writeHead(303, {
      Location: "/",
      "Set-Cookie": this._sessions.cookie(id),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer"
    });
    res.end();
  }

  private _subscribe(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store"
    });
    this._clients.add(res);
    // 升級後連回來的分頁靠版本得知要重新載入
    res.write(
      `data: ${JSON.stringify({ channel: "service:version", payload: version })}\n\n`
    );
    req.on("close", () => this._clients.delete(res));
    res.on("error", () => this._clients.delete(res));
  }

  private async _readJson(req: IncomingMessage): Promise<any> {
    if (!req.headers["content-type"]?.startsWith("application/json")) {
      throw httpError(415, "Expected application/json");
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) throw httpError(413, "Request is too large");
      chunks.push(chunk);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
      if (body && typeof body === "object") return body;
    } catch {
      // 下面統一回報
    }
    throw httpError(400, "Invalid JSON");
  }

  private _serveFile(res: ServerResponse, pathname: string) {
    let relative: string;
    try {
      relative = decodeURIComponent(pathname);
    } catch {
      throw httpError(400, "Invalid path");
    }
    const file = path.join(
      this._webRoot,
      path.posix.normalize(relative === "/" ? "/index.html" : relative)
    );
    if (
      !file.startsWith(this._webRoot + path.sep) ||
      !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    ) {
      throw httpError(404, "Not found");
    }
    // assets 的檔名帶內容雜湊，可長期快取；其餘每次確認，升級後才會拿到新版
    this._send(
      res,
      200,
      path.extname(file),
      fs.readFileSync(file),
      relative.startsWith("/assets/")
        ? "private, max-age=31536000, immutable"
        : "no-cache"
    );
  }

  private _serveLog(res: ServerResponse) {
    const file = path.join(stateDirectory(), "logs", "main.log");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="skylab-connect.log"'
    );
    this._send(res, 200, ".txt", fs.readFileSync(file));
  }

  private _json(res: ServerResponse, status: number, body: unknown) {
    this._send(res, status, ".json", JSON.stringify(body));
  }

  private _send(
    res: ServerResponse,
    status: number,
    extension: string,
    body: string | Buffer,
    cacheControl = "no-store"
  ) {
    res.writeHead(status, {
      "Content-Type": CONTENT_TYPES[extension] ?? "application/octet-stream",
      "Cache-Control": cacheControl,
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    });
    res.end(body);
  }
}

export default HttpApi;
