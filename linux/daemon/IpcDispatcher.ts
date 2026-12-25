import BeanFactory from "../../electron/core/BeanFactory";
import {
  BusinessError,
  ResponseCode,
  bizCodeOf
} from "../../electron/core/BusinessError";
import { ipcRouters, listeners } from "../../electron/core/IpcRouter";
import Logger from "../../electron/core/Logger";
import SkyLabService from "../../electron/service/SkyLabService";
import SystemService, {
  sshArguments
} from "../../electron/service/SystemService";
import WireGuardTunnelService from "../../electron/service/WireGuardTunnelService";
import ResponseUtils from "../../electron/utils/ResponseUtils";
import SshLoginUtils from "../../electron/utils/SshLoginUtils";
import { onOpenExternal } from "../runtime/electron";
import { INSTALL_COMMAND } from "../runtime/installCommand";
import ConnectionKeeper from "./ConnectionKeeper";

type Reply = ApiResponse<any>;
type Broadcast = (channel: string, payload: Reply) => void;
type Handler = (args: any, jump: string) => Promise<unknown>;

const AUTH_EVENT_CHANNEL = "auth:event";
const { AUTH, SETTINGS, TUNNEL, SYSTEM, UPDATE, LOG } = ipcRouters;
const routes = new Map(
  Object.values(ipcRouters).flatMap(group =>
    Object.values(group).map(route => [route.path, route.controller] as const)
  )
);
/** 會改變共用狀態的操作：完成後把最新狀態推給所有分頁與 CLI */
const MUTATIONS = new Set(
  [
    AUTH.startLogin,
    AUTH.cancelLogin,
    AUTH.logout,
    SETTINGS.saveSettings,
    SETTINGS.saveLanguage,
    TUNNEL.start,
    TUNNEL.stop,
    TUNNEL.refresh
  ].map(route => route.path)
);

/**
 * 讓桌面版的 controller 直接服務 CLI 與網頁：同樣的路由、參數與回覆格式。
 * 只有「在這台電腦開視窗」的功能另外處理，改成回傳連線資訊由前端呈現。
 */
class IpcDispatcher {
  private _loginUrl = "";
  private _loginStart: Promise<Reply> | null = null;
  private readonly _handlers: Record<string, Handler>;

  constructor(
    private readonly _keeper: ConnectionKeeper,
    private readonly _broadcast: Broadcast
  ) {
    onOpenExternal(url => {
      this._loginUrl = url;
    });
    const unavailable: Handler = async () => {
      throw new BusinessError(
        ResponseCode.OPEN_FAILED,
        "Not available in the background service."
      );
    };
    this._handlers = {
      [SYSTEM.openSsh.path]: (args, jump) => this._sshTarget(args, jump),
      [SYSTEM.openRdp.path]: (args, jump) => this._rdpTarget(args, jump),
      [SYSTEM.openUrl.path]: unavailable,
      [SYSTEM.openAppData.path]: unavailable,
      [SYSTEM.openThirdPartyNotices.path]: unavailable,
      [SYSTEM.relaunchApp.path]: unavailable,
      [LOG.openAppLogFile.path]: unavailable,
      // 服務沒有安裝套件的權限，更新由使用者執行安裝指令
      [UPDATE.install.path]: async () => {
        throw new BusinessError(ResponseCode.UPDATE_INSTALL_FAILED);
      }
    };
    // controller 主動推送訊息的對象：桌面版是視窗，這裡是所有連線中的前端
    BeanFactory.setBean("win", {
      isDestroyed: () => false,
      webContents: {
        send: (channel: string, payload: Reply) => this._push(channel, payload)
      }
    });
  }

  get autoReconnect(): boolean {
    return this._keeper.wanted;
  }

  has(channel: unknown): channel is string {
    return typeof channel === "string" && routes.has(channel);
  }

  /** jump：呼叫端從哪個 SSH 登入位址過來（CLI 開的網頁才有） */
  async dispatch(channel: string, args: unknown, jump = ""): Promise<Reply> {
    // 先記下意圖：連線失敗也要由背景持續重試，中斷則要搶在自動重連之前
    if (channel === TUNNEL.start.path) this._keeper.setWanted(true);
    if (channel === TUNNEL.stop.path || channel === AUTH.logout.path) {
      this._keeper.setWanted(false);
    }
    const handler = this._handlers[channel];
    const reply = handler
      ? await this._run(channel, handler, args, jump)
      : channel === AUTH.startLogin.path
        ? await this._startLogin()
        : await this._callController(channel, args);
    if (
      channel === AUTH.getAuthState.path ||
      channel === AUTH.startLogin.path
    ) {
      this._attachLoginUrl(reply);
    }
    if (channel === UPDATE.check.path && reply.data) {
      reply.data = { ...reply.data, installCommand: INSTALL_COMMAND };
    }
    if (MUTATIONS.has(channel)) void this.syncClients();
    return reply;
  }

  /** 推送登入、設定與連線的現況；沿用各路由的回覆格式，前端不必另外處理 */
  async syncClients(): Promise<void> {
    try {
      for (const route of [AUTH.getAuthState, SETTINGS.getSettings]) {
        const reply = await this.dispatch(route.path, undefined);
        this._broadcast(`${route.path}:hook`, reply);
      }
      this._broadcast(
        listeners.watchTunnel.channel,
        await this._callController(TUNNEL.getStatus.path, undefined)
      );
    } catch (error) {
      Logger.error("IpcDispatcher.syncClients", error as Error);
    }
  }

  private _push(channel: string, payload: Reply) {
    this._broadcast(channel, payload);
    if (channel !== AUTH_EVENT_CHANNEL) return;
    this._loginUrl = "";
    // 桌面版由畫面在登入後開始連線；這裡不能假設有人開著網頁
    if (payload.data?.type === "login-success") {
      this._keeper.setWanted(true);
      void this._keeper.check();
    }
    void this.syncClients();
  }

  /** 兩個前端同時按登入時共用同一次，後到的才拿得到登入網址 */
  private async _startLogin(): Promise<Reply> {
    this._loginStart ??= this._callController(
      AUTH.startLogin.path,
      undefined
    ).finally(() => {
      this._loginStart = null;
    });
    return { ...(await this._loginStart) };
  }

  private _callController(channel: string, args: unknown): Promise<Reply> {
    const [beanName, method] = routes.get(channel)!.split(".");
    const controller = BeanFactory.getBean<any>(beanName);
    return new Promise((resolve, reject) => {
      const event = {
        reply: (_channel: string, reply: Reply) => resolve(reply),
        sender: { isDestroyed: () => false, send: this._broadcast }
      };
      Promise.resolve(
        controller[method]({ channel: `${channel}:hook`, args, event })
      ).catch(reject);
    });
  }

  private async _run(
    channel: string,
    handler: Handler,
    args: unknown,
    jump: string
  ): Promise<Reply> {
    try {
      return ResponseUtils.success(await handler(args, jump));
    } catch (error) {
      Logger.error(`IpcDispatcher.${channel}`, error as Error);
      return ResponseUtils.fail(
        error instanceof BusinessError
          ? error
          : new BusinessError(
              ResponseCode.OPEN_FAILED,
              (error as Error).message
            )
      );
    }
  }

  private _attachLoginUrl(reply: Reply) {
    if (reply.bizCode !== bizCodeOf(ResponseCode.SUCCESS)) return;
    const { data } = reply;
    if (data?.loginInProgress === false) this._loginUrl = "";
    reply.data = { ...data, loginUrl: this._loginUrl };
  }

  /** 只接受目前授權清單裡的目標，前端不能拿這裡去探測其他主機 */
  private _target(service: "ssh" | "rdp", match: Partial<SkyLabTunnelInfo>) {
    const tunnel: WireGuardTunnelService = BeanFactory.getBean(
      "wireGuardTunnelService"
    );
    const target = tunnel.tunnels.find(
      item =>
        item.service === service &&
        Object.entries(match).every(([key, value]) => item[key] === value)
    );
    if (!target) throw new Error("The machine is not available");
    return target;
  }

  private async _sshTarget(args: any, jump: string): Promise<SkyLabSshLaunch> {
    const vmid = Number(args?.vmid);
    const { host, port } = this._target("ssh", { vmid });
    const skyLabService: SkyLabService = BeanFactory.getBean("SkyLabService");
    const { hostKeyAlias, resourceType } =
      await skyLabService.getSshTarget(vmid);
    const user = SshLoginUtils.loginUser(resourceType, args?.username);
    if (!user) throw new BusinessError(ResponseCode.SSH_USERNAME_REQUIRED);
    return {
      service: "ssh",
      vmid,
      user,
      args: sshArguments(port!, user, host!, hostKeyAlias),
      jump
    };
  }

  private async _rdpTarget(args: any, jump: string): Promise<SkyLabRdpLaunch> {
    const { vmid, host, port } = this._target("rdp", {
      host: String(args?.host),
      port: Number(args?.port)
    });
    const systemService: SystemService = BeanFactory.getBean("systemService");
    await systemService.checkRdpAvailability(host!, port!);
    return { service: "rdp", vmid: vmid!, host: host!, port: port!, jump };
  }
}

export default IpcDispatcher;
