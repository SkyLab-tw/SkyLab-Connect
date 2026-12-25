import { spawnSync } from "child_process";
import http from "http";
import { BusinessError, ResponseCode } from "../../electron/core/BusinessError";
import { SERVICE_GROUP, socketPath } from "../runtime/paths";

/** 背景服務回報的失敗；bizCode 對應 src/lang 的說明文字 */
export class ServiceError extends Error {
  constructor(
    readonly bizCode: string,
    message: string
  ) {
    super(message);
  }
}

/** 沒有權限連到背景服務 */
export class PermissionError extends Error {}

const connectionError = (error: NodeJS.ErrnoException): Error =>
  error.code === "EACCES"
    ? new PermissionError(error.message)
    : new BusinessError(ResponseCode.SERVICE_UNREACHABLE, error.message);

const request = (
  method: string,
  path: string,
  body?: unknown
): Promise<http.IncomingMessage> =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: socketPath(),
        method,
        path,
        headers: body ? { "Content-Type": "application/json" } : {}
      },
      resolve
    );
    req.on("error", error => reject(connectionError(error)));
    req.end(body ? JSON.stringify(body) : undefined);
  });

export const api = async <T = any>(
  method: string,
  path: string,
  body?: unknown
): Promise<T> => {
  const response = await request(method, path, body);
  const chunks: Buffer[] = [];
  try {
    for await (const chunk of response) chunks.push(chunk);
  } catch (error) {
    throw connectionError(error as NodeJS.ErrnoException);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  if (response.statusCode !== 200) {
    throw new BusinessError(ResponseCode.INTERNAL_ERROR, data.error);
  }
  return data;
};

/** 呼叫跟桌面版相同的路由；失敗時丟出帶錯誤碼的例外 */
export const call = async <T = any>(
  route: IpcRouter,
  args?: unknown
): Promise<T> => {
  const reply = await api<ApiResponse<T>>("POST", "/api/ipc", {
    channel: route.path,
    args
  });
  if (reply.bizCode !== "A1000") {
    throw new ServiceError(reply.bizCode, reply.message);
  }
  return reply.data;
};

/** 訂閱背景服務主動推送的事件；回傳取消函式 */
export const subscribe = async (
  onEvent: (channel: string, payload: ApiResponse<any>) => void,
  onClose: (error: Error) => void
): Promise<() => void> => {
  const response = await request("GET", "/api/events");
  let buffer = "";
  let closed = false;
  response.setEncoding("utf-8");
  response.on("data", (text: string) => {
    buffer += text;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop()!;
    for (const block of blocks) {
      if (!block.startsWith("data: ")) continue;
      const { channel, payload } = JSON.parse(block.slice(6));
      onEvent(channel, payload);
    }
  });
  const lost = () => {
    if (closed) return;
    closed = true;
    onClose(new BusinessError(ResponseCode.SERVICE_UNREACHABLE));
  };
  response.on("close", lost);
  response.on("error", lost);
  return () => {
    closed = true;
    response.destroy();
  };
};

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

/**
 * 剛被加進服務群組的使用者，要重新登入才會生效；sg 能在目前的終端機直接套用。
 * 不在群組裡（或已經試過）就回傳 false，由呼叫端提示改用 sudo。
 */
export const retryWithServiceGroup = (): boolean => {
  if (process.env.SKYLAB_GROUP_RETRY) return false;
  const user = spawnSync("id", ["-un"], { encoding: "utf-8" }).stdout?.trim();
  const groups = user
    ? spawnSync("id", ["-nG", user], { encoding: "utf-8" }).stdout
    : "";
  if (!groups?.trim().split(" ").includes(SERVICE_GROUP)) return false;
  const command = [
    process.execPath,
    ...process.execArgv,
    ...process.argv.slice(1)
  ]
    .map(shellQuote)
    .join(" ");
  const result = spawnSync("sg", [SERVICE_GROUP, "-c", command], {
    stdio: "inherit",
    env: { ...process.env, SKYLAB_GROUP_RETRY: "1" }
  });
  if (result.error) return false;
  process.exit(result.status ?? 1);
};
