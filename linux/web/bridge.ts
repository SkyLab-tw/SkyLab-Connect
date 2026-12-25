/**
 * 瀏覽器版的 window.electronIpcRenderer：畫面程式跟桌面版是同一份，
 * 只有這裡把 IPC 換成對背景服務的 HTTP 請求與事件串流。在畫面程式之前載入。
 */
import { ipcRouters, listeners } from "../../electron/core/IpcRouter";

type RendererListener = (event: unknown, payload: ApiResponse<any>) => void;

const { AUTH, SETTINGS, SYSTEM, TUNNEL } = ipcRouters;
const RETRY_MS = 3000;
/** 斷線超過這段時間才顯示錯誤，切換網路或電腦剛喚醒時不會閃一下 */
const OFFLINE_NOTICE_MS = 5000;
/** 瀏覽器對同一主機最多六條連線，放著不看的分頁要讓出事件串流 */
const HIDDEN_CLOSE_MS = 5 * 60_000;

const registered = new Map<string, Set<RendererListener>>();
const emit = (channel: string, payload: ApiResponse<any>) => {
  for (const listener of [...(registered.get(channel) ?? [])]) {
    listener({}, payload);
  }
};
const success = (data?: unknown): ApiResponse<any> => ({
  bizCode: "A1000",
  data,
  message: ""
});
const unreachable = (message: string): ApiResponse<any> => ({
  bizCode: "B1024",
  data: null,
  message
});

const request = async (channel: string, args?: unknown) => {
  try {
    const response = await fetch("/api/ipc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel, args })
    });
    if (response.status === 401) location.reload(); // 顯示重新取得連結的說明頁
    if (!response.ok) return unreachable(`HTTP ${response.status}`);
    return (await response.json()) as ApiResponse<any>;
  } catch (error) {
    return unreachable((error as Error).message);
  }
};

const openTab = (url: string) => {
  if (!/^https?:$/.test(new URL(url).protocol)) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
};

/** 登入網址要等背景服務回覆；先在點擊當下開好分頁，才不會被當成彈出式視窗擋掉 */
const startLogin = async () => {
  const tab = window.open("", "_blank");
  const reply = await request(AUTH.startLogin.path);
  const loginUrl: string | undefined = reply.data?.loginUrl;
  if (tab && loginUrl) {
    tab.opener = null;
    tab.location.replace(loginUrl);
  } else tab?.close();
  return reply;
};

/** 在使用者這台電腦上完成的動作，不送到背景服務 */
const local: Record<
  string,
  (args: any) => ApiResponse<any> | Promise<ApiResponse<any>>
> = {
  [AUTH.startLogin.path]: startLogin,
  [SYSTEM.openUrl.path]: args =>
    openTab(args.url) ? success() : { ...unreachable(""), bizCode: "B1018" },
  [SYSTEM.openAppData.path]: () => {
    location.assign("/api/log");
    return success();
  },
  [SYSTEM.openThirdPartyNotices.path]: () => {
    openTab(`${location.origin}/THIRD_PARTY_NOTICES.txt`);
    return success();
  }
};

const send = async (channel: string, args?: unknown) => {
  const reply = await (local[channel]?.(args) ?? request(channel, args));
  emit(`${channel}:hook`, reply);
};

let source: EventSource | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let offlineTimer: ReturnType<typeof setTimeout> | undefined;
let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
let interrupted = false;
let serviceVersion = "";

const connect = () => {
  clearTimeout(retryTimer);
  source?.close();
  source = new EventSource("/api/events");
  source.onopen = () => {
    clearTimeout(offlineTimer);
    offlineTimer = undefined;
    if (!interrupted) return;
    interrupted = false;
    // 中斷期間的事件都沒收到，重新查一次現況
    for (const route of [
      AUTH.getAuthState,
      SETTINGS.getSettings,
      TUNNEL.getStatus
    ]) {
      void send(route.path);
    }
  };
  source.onmessage = ({ data }) => {
    const { channel, payload } = JSON.parse(data);
    if (channel === "service:version") {
      // 背景服務升級後，開著的分頁要換成同版的畫面
      if (serviceVersion && serviceVersion !== payload) location.reload();
      serviceVersion = payload;
      return;
    }
    emit(channel, payload);
  };
  source.onerror = () => {
    source?.close();
    interrupted = true;
    offlineTimer ??= setTimeout(
      () =>
        emit(
          listeners.watchTunnel.channel,
          success({
            running: false,
            lastStartTime: -1,
            connectionError: "The background service is not reachable.",
            connectionErrorCode: "B1024",
            tunnels: []
          } satisfies TunnelStatusInfo)
        ),
      OFFLINE_NOTICE_MS
    );
    retryTimer = setTimeout(async () => {
      // EventSource 看不到狀態碼；一般請求遇到 401 會改顯示說明頁
      await request(TUNNEL.getStatus.path);
      connect();
    }, RETRY_MS);
  };
};

document.addEventListener("visibilitychange", () => {
  clearTimeout(hiddenTimer);
  if (document.hidden) {
    hiddenTimer = setTimeout(() => {
      clearTimeout(retryTimer);
      clearTimeout(offlineTimer);
      offlineTimer = undefined;
      source?.close();
      source = null;
      interrupted = true;
    }, HIDDEN_CLOSE_MS);
  } else if (!source) connect();
});

window.skylabWeb = true;
window.electronIpcRenderer = {
  send: (channel, args) => void send(channel, args),
  on(channel, listener) {
    const existing = registered.get(channel) ?? new Set();
    registered.set(channel, existing.add(listener));
  },
  removeListener: (channel, listener) =>
    void registered.get(channel)?.delete(listener),
  removeAllListeners: channel => void registered.delete(channel)
};
connect();
