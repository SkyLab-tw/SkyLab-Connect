import { spawn, spawnSync } from "child_process";
import fs from "fs";
import { hostname, userInfo } from "os";
import { createInterface } from "node:readline/promises";
import { parseArgs, type ParseArgsConfig } from "util";
import { BusinessError } from "../../electron/core/BusinessError";
import { ipcRouters } from "../../electron/core/IpcRouter";
import BackendUrlUtils from "../../electron/utils/BackendUrlUtils";
import SshLoginUtils from "../../electron/utils/SshLoginUtils";
import { version } from "../../package.json";
import { INSTALL_COMMAND } from "../runtime/installCommand";
import { describeError, format, resourceStatus, text } from "./messages";
import {
  PermissionError,
  ServiceError,
  api,
  call,
  retryWithServiceGroup,
  subscribe
} from "./ServiceClient";

const { AUTH, RESOURCE, SESSION, SETTINGS, SYSTEM, TUNNEL, UPDATE } =
  ipcRouters;
const LANGUAGES = ["zh-TW", "en-US", "ja"];
const RDP_FORWARD_PORT = 13389;

type ServiceInfo = { version: string; webPort: number; webError: string };
type AuthState = {
  loggedIn: boolean;
  loginInProgress: boolean;
  loginUrl: string;
};
type Machine = SkyLabResource & { services: string[] };

/** 已經是給使用者看的說明，直接印出 */
class UserError extends Error {}

const print = (line = "") => console.log(line);
const hasDesktop = () =>
  !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY) &&
  !process.env.SSH_CONNECTION;

const parse = <T extends NonNullable<ParseArgsConfig["options"]>>(
  args: string[],
  options: T,
  positionals: [min: number, max: number] = [0, 0]
) => {
  let result;
  try {
    result = parseArgs({ args, options, allowPositionals: true });
  } catch (error) {
    throw new UserError(
      format(text.invalidArguments, { detail: (error as Error).message })
    );
  }
  const count = result.positionals.length;
  if (count < positionals[0] || count > positionals[1]) {
    throw new UserError(
      format(text.invalidArguments, {
        detail: result.positionals.join(" ") || "—"
      })
    );
  }
  return result;
};

const ask = async (question: string): Promise<string> => {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stderr
  });
  try {
    return (await prompt.question(question)).trim();
  } finally {
    prompt.close();
  }
};

/** 全形字在終端機占兩格 */
const width = (value: string) =>
  [...value].reduce(
    (total, char) =>
      total + (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u.test(char) ? 2 : 1),
    0
  );
const table = (rows: string[][]) => {
  const widths = rows[0].map((_, column) =>
    Math.max(...rows.map(row => width(row[column])))
  );
  for (const row of rows) {
    print(
      row
        .map((cell, i) => cell + " ".repeat(widths[i] - width(cell)))
        .join("  ")
        .trimEnd()
    );
  }
};

const listMachines = async (): Promise<Machine[]> => {
  const [resources, status] = await Promise.all([
    call<SkyLabResource[]>(RESOURCE.listMyResources),
    call<TunnelStatusInfo>(TUNNEL.getStatus)
  ]);
  return resources
    .filter(resource => resource.vmid != null && !resource.is_placeholder)
    .map(resource => ({
      ...resource,
      services: status.tunnels
        .filter(target => target.vmid === resource.vmid)
        .map(target => String(target.service))
    }));
};

const findMachine = async (query: string): Promise<Machine> => {
  const machines = await listMachines();
  const name = query.toLowerCase();
  const matches =
    [
      machines.filter(item => String(item.vmid) === query),
      machines.filter(item => item.name.toLowerCase() === name),
      machines.filter(item => item.name.toLowerCase().includes(name))
    ].find(found => found.length) ?? [];
  if (matches.length === 1) return matches[0];
  if (!matches.length) {
    throw new UserError(format(text.machineNotFound, { name: query }));
  }
  throw new UserError(
    format(text.machineAmbiguous, {
      name: query,
      matches: matches.map(item => `${item.vmid} (${item.name})`).join(", ")
    })
  );
};

/** 確認已連線且這台機器開放指定的服務 */
const reachableMachine = async (query: string, service: "ssh" | "rdp") => {
  const status = await call<TunnelStatusInfo>(TUNNEL.getStatus);
  if (!status.running) throw new UserError(text.notConnected);
  const machine = await findMachine(query);
  if (!machine.services.includes(service)) {
    throw new UserError(
      format(text.machineUnavailable, {
        name: machine.name,
        service: service.toUpperCase()
      })
    );
  }
  return { machine, status };
};

const saveServer = async (value: string): Promise<void> => {
  const parsed = BackendUrlUtils.parse(value);
  if (parsed.ok === false) {
    throw new UserError(format(text.invalidArguments, { detail: value }));
  }
  const current = await call<SkyLabSettings>(SETTINGS.getSettings);
  if (current.backendUrl === parsed.url) return;
  const auth = await call<AuthState>(AUTH.getAuthState);
  // 跟畫面相同的順序：先在舊伺服器登出並撤銷授權，再換網址
  if (auth.loggedIn) {
    print(text.confirmServer);
    await call(AUTH.logout);
  }
  await call(SETTINGS.saveSettings, { backendUrl: parsed.url });
};

const signIn = async (): Promise<void> => {
  let finish: (error?: Error) => void = () => undefined;
  const finished = new Promise<void>((resolve, reject) => {
    finish = error => (error ? reject(error) : resolve());
  });
  let started = false;
  // 網頁或另一個終端機也可能完成或取消同一次登入，所以等事件而不是自己輪詢
  const unsubscribe = await subscribe((channel, payload) => {
    if (channel === `${AUTH.getAuthState.path}:hook`) {
      const { loggedIn, loginInProgress } = payload.data ?? {};
      if (started && loggedIn === false && !loginInProgress) {
        finish(new UserError(text.loginCancelled));
      }
      return;
    }
    if (channel !== "auth:event") return;
    const { type, errorCode } = payload.data;
    if (type === "login-success") finish();
    else if (type === "login-cancelled") {
      finish(new UserError(text.loginCancelled));
    } else finish(new ServiceError(errorCode ?? "B1000", type));
  }, finish);
  finished.catch(() => undefined);
  const cancel = () => {
    void call(AUTH.cancelLogin)
      .catch(() => undefined)
      .finally(() => {
        finish(new UserError(text.loginCancelled));
      });
  };
  process.once("SIGINT", cancel);
  try {
    const { loginUrl } = await call<AuthState>(AUTH.startLogin);
    started = true;
    print(format(text.loginOpen, { minutes: 5 }));
    print(`\n  ${loginUrl}\n`);
    print(text.loginWaiting);
    if (hasDesktop()) openBrowser(loginUrl);
    await finished;
    print(text.loginDone);
  } finally {
    process.off("SIGINT", cancel);
    unsubscribe();
  }
};

const openBrowser = (url: string) => {
  const child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined); // 網址已印出，開不了就由使用者自行開啟
  child.unref();
};

const connectionState = (
  status: TunnelStatusInfo,
  auth: AuthState,
  autoReconnect: boolean
): string => {
  if (status.running && !status.connectionError) {
    return status.connected ? text.stateConnected : text.stateWaiting;
  }
  if (!autoReconnect) return text.stateStopped;
  return auth.loggedIn ? text.stateRetrying : text.stateNeedLogin;
};

const showStatus = async (json: boolean): Promise<boolean> => {
  const [status, auth, settings, { wanted }] = await Promise.all([
    call<TunnelStatusInfo>(TUNNEL.getStatus),
    call<AuthState>(AUTH.getAuthState),
    call<SkyLabSettings>(SETTINGS.getSettings),
    api<{ wanted: boolean }>("GET", "/api/info")
  ]);
  const connected = status.running && !status.connectionError;
  if (json) {
    print(
      JSON.stringify(
        {
          connected: !!(connected && status.connected),
          running: status.running,
          autoReconnect: wanted,
          loggedIn: auth.loggedIn,
          server: settings.backendUrl || null,
          interface: status.interfaceName ?? null,
          latestHandshakeAt: status.latestHandshakeAt ?? null,
          errorCode:
            status.connectionErrorCode ?? status.leaseRefreshErrorCode ?? null,
          targets: status.tunnels
        },
        null,
        2
      )
    );
    return connected;
  }
  const rows = [
    [text.labelState, connectionState(status, auth, wanted)],
    [text.labelServer, settings.backendUrl || "—"]
  ];
  if (status.interfaceName) {
    rows.push([text.labelInterface, status.interfaceName]);
    rows.push([
      text.labelMachines,
      String(new Set(status.tunnels.map(target => target.vmid)).size)
    ]);
  }
  if (status.latestHandshakeAt) {
    rows.push([
      text.labelHandshake,
      new Date(status.latestHandshakeAt).toLocaleString()
    ]);
  }
  const errorCode = status.connectionErrorCode ?? status.leaseRefreshErrorCode;
  if (errorCode) rows.push([text.labelError, describeError(errorCode)]);
  table(rows);
  if (auth.loggedIn) await showWarnings();
  return connected;
};

/** 沒開網頁時看不到自動關機與到期提醒，所以狀態裡一併列出 */
const showWarnings = async () => {
  const sessions = await call<SkyLabSessionStatus[]>(
    SESSION.getSessionStatuses
  ).catch(() => []);
  for (const session of sessions.filter(item => item.should_warn)) {
    const expiry = session.warn_reason === "expiry";
    print(
      "! " +
        format(expiry ? text.warnExpiry : text.warnAutoStop, {
          vmid: session.vmid,
          hours: session.hours_until_expiry ?? "?",
          minutes: session.minutes_until_stop ?? "?"
        })
    );
  }
};

/** 目前這個終端機是從哪個位址 SSH 進來的，組成使用者電腦上可用的登入位址 */
const sshLoginAddress = (): string => {
  const [, , address, port] = (process.env.SSH_CONNECTION ?? "").split(" ");
  if (!address) return "";
  const user = process.env.SUDO_USER || userInfo().username;
  const host = address.includes(":") ? `[${address}]` : address;
  return `${user}@${host}${port === "22" ? "" : `:${port}`}`;
};
const forwardCommand = (login: string, forward: string) => {
  const [, target, port] = login.match(/^(.+?@(?:\[.+\]|[^:]+))(?::(\d+))?$/)!;
  return `ssh -N -L ${forward}${port ? ` -p ${port}` : ""} ${target.replace(/[[\]]/g, "")}`;
};

const runInteractive = (command: string, args: string[]): Promise<number> =>
  new Promise((resolve, reject) => {
    // Ctrl+C 由前景的子程序處理
    const ignore = () => undefined;
    process.on("SIGINT", ignore);
    const child = spawn(command, args, { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      process.off("SIGINT", ignore);
      resolve(signal ? 1 : (code ?? 1));
    });
  });

const commandExists = (command: string, args: string[]) =>
  !spawnSync(command, args, { stdio: "ignore" }).error;

const commands: Record<string, (args: string[]) => Promise<number | void>> = {
  async up(args) {
    const { values } = parse(args, { server: { type: "string" } });
    if (values.server) await saveServer(values.server);
    const settings = await call<SkyLabSettings>(SETTINGS.getSettings);
    if (!settings.backendUrl) {
      if (!process.stdin.isTTY) throw new UserError(text.needServer);
      await saveServer(await ask(text.askServer));
    }
    const auth = await call<AuthState>(AUTH.getAuthState);
    if (!auth.loggedIn) await signIn();
    print(text.connecting);
    await call(TUNNEL.start);
    print(text.connected);
    await showStatus(false);
  },

  async down(args) {
    parse(args, {});
    await call(TUNNEL.stop);
    print(text.disconnected);
  },

  async status(args) {
    const { values } = parse(args, { json: { type: "boolean" } });
    return (await showStatus(!!values.json)) ? 0 : 1;
  },

  async list(args) {
    const { values } = parse(args, { json: { type: "boolean" } });
    const machines = await listMachines();
    if (values.json) {
      print(JSON.stringify(machines, null, 2));
      return;
    }
    if (!machines.length) {
      print(text.noMachines);
      return;
    }
    table([
      text.columns,
      ...machines.map(item => [
        String(item.vmid),
        item.name,
        resourceStatus(item.status),
        item.ip_address || "—",
        item.services.join(", ") || "—"
      ])
    ]);
  },

  async ssh(args) {
    const separator = args.indexOf("--");
    const own = separator < 0 ? args : args.slice(0, separator);
    const extra = separator < 0 ? [] : args.slice(separator + 1);
    const { values, positionals } = parse(
      own,
      { login: { type: "string", short: "l" } },
      [1, 1]
    );
    const [, inlineUser, query] = positionals[0].match(/^(?:([^@]*)@)?(.*)$/)!;
    const { machine } = await reachableMachine(query, "ssh");
    let username = values.login ?? inlineUser;
    if (!username && !SshLoginUtils.isContainer(machine.type)) {
      if (!process.stdin.isTTY) {
        throw new UserError(format(text.needUsername, { name: machine.name }));
      }
      username = await ask(format(text.askUsername, { name: machine.name }));
    }
    const launch = await call<SkyLabSshLaunch>(SYSTEM.openSsh, {
      vmid: machine.vmid,
      username
    });
    return runInteractive("ssh", [...launch.args, ...extra]);
  },

  async rdp(args) {
    const { positionals } = parse(args, {}, [1, 1]);
    const { machine, status } = await reachableMachine(positionals[0], "rdp");
    const { host, port } = status.tunnels.find(
      item => item.vmid === machine.vmid && item.service === "rdp"
    )!;
    const launch = await call<SkyLabRdpLaunch>(SYSTEM.openRdp, { host, port });
    const target = `${launch.host}:${launch.port}`;
    if (hasDesktop()) {
      const client = ["xfreerdp3", "xfreerdp"].find(name =>
        commandExists(name, ["/version"])
      );
      if (client) return runInteractive(client, [`/v:${target}`]);
      print(format(text.rdpDirect, { target }));
      return;
    }
    const login = sshLoginAddress() || `${userInfo().username}@${hostname()}`;
    print(format(text.rdpForward, { port: RDP_FORWARD_PORT }));
    print(`\n  ${forwardCommand(login, `${RDP_FORWARD_PORT}:${target}`)}\n`);
  },

  async extend(args) {
    const { positionals } = parse(args, {}, [1, 1]);
    const machine = await findMachine(positionals[0]);
    const result = await call<SkyLabExtendResult>(SESSION.extendSession, {
      vmid: machine.vmid
    });
    print(
      format(text.extended, {
        minutes: result.extended_minutes,
        time: new Date(result.auto_stop_at).toLocaleString()
      })
    );
  },

  async web(args) {
    const { values } = parse(args, {
      "no-open": { type: "boolean" },
      revoke: { type: "boolean" }
    });
    if (values.revoke) {
      await api("POST", "/api/web-logout", {});
      print(text.webRevoked);
      return;
    }
    const info = await api<ServiceInfo>("GET", "/api/info");
    if (!info.webPort) {
      throw new UserError(
        format(text.webUnavailable, { error: info.webError })
      );
    }
    const jump = sshLoginAddress();
    const { path } = await api<{ path: string }>("POST", "/api/web-login", {
      jump
    });
    const { webPort } = info;
    const link = `http://127.0.0.1:${webPort}${path}`;
    if (jump) {
      print(text.webForward);
      print(`\n  ${forwardCommand(jump, `${webPort}:127.0.0.1:${webPort}`)}\n`);
    }
    print(text.webLink);
    print(`\n  ${link}\n`);
    if (hasDesktop() && !values["no-open"]) openBrowser(link);
  },

  async config(args) {
    const { positionals } = parse(args, {}, [0, 2]);
    const [key, value] = positionals;
    if (value === undefined) {
      const settings = await call<SkyLabSettings>(SETTINGS.getSettings);
      const current: Record<string, string> = {
        server: settings.backendUrl || "",
        language: settings.language || "",
        autostart: settings.launchAtStartup ? "on" : "off"
      };
      if (!key) table(Object.entries(current));
      else if (key in current) print(current[key]);
      else throw new UserError(text.configKeys);
      return;
    }
    if (key === "server") await saveServer(value);
    else if (key === "language" && LANGUAGES.includes(value)) {
      await call(SETTINGS.saveSettings, { language: value });
    } else if (key === "autostart" && ["on", "off"].includes(value)) {
      await call(SETTINGS.saveSettings, { launchAtStartup: value === "on" });
    } else throw new UserError(text.configKeys);
    print(text.saved);
  },

  async update(args) {
    parse(args, {});
    const info = await call<SkyLabUpdateInfo | null>(UPDATE.check);
    if (!info) throw new UserError(text.updateFailed);
    const values = { version: info.currentVersion, latest: info.latestVersion };
    if (!info.updateAvailable) {
      print(format(text.updateLatest, values));
      return;
    }
    print(format(text.updateAvailable, values));
    print(`\n  ${INSTALL_COMMAND}\n`);
  },

  async logs(args) {
    return runInteractive("journalctl", ["-u", "skylab-connect", ...args]);
  },

  async doctor(args) {
    parse(args, {});
    const rows: Array<[ok: boolean, label: string, detail: string]> = [];
    const labels = text.doctor;
    rows.push([
      fs.existsSync("/sys/module/wireguard") ||
        spawnSync("modprobe", ["-n", "-q", "wireguard"]).status === 0,
      labels.wireguard,
      ""
    ]);
    rows.push([
      commandExists("ip", ["-V"]) && commandExists("wg", ["--version"]),
      labels.tools,
      ""
    ]);
    try {
      const info = await api<ServiceInfo>("GET", "/api/info");
      rows.unshift([true, labels.service, info.version]);
      rows.push([info.version === version, labels.version, version]);
      rows.push([
        !!info.webPort,
        labels.web,
        info.webPort ? `http://127.0.0.1:${info.webPort}` : info.webError
      ]);
      const settings = await call<SkyLabSettings>(SETTINGS.getSettings);
      rows.push([
        !!settings.backendUrl,
        labels.server,
        settings.backendUrl || ""
      ]);
      const auth = await call<AuthState>(AUTH.getAuthState);
      rows.push([auth.loggedIn, labels.login, ""]);
      const status = await call<TunnelStatusInfo>(TUNNEL.getStatus);
      const errorCode =
        status.connectionErrorCode ?? status.leaseRefreshErrorCode;
      rows.push([
        !!status.connected && !errorCode,
        labels.tunnel,
        errorCode ? describeError(errorCode) : (status.interfaceName ?? "")
      ]);
    } catch (error) {
      if (error instanceof PermissionError) throw error;
      rows.unshift([false, labels.service, (error as Error).message]);
    }
    for (const [ok, label, detail] of rows) {
      print(`${ok ? "✓" : "✗"} ${label}${detail ? `  ${detail}` : ""}`);
    }
    return rows.every(([ok]) => ok) ? 0 : 1;
  },

  async logout(args) {
    parse(args, {});
    await call(AUTH.logout);
    print(text.loggedOut);
  },

  async version() {
    print(version);
  },

  async help() {
    print(text.usage);
  }
};
const ALIASES: Record<string, string> = {
  "--help": "help",
  "-h": "help",
  "--version": "version",
  "-v": "version"
};

const main = async (): Promise<number> => {
  const [given = "help", ...args] = process.argv.slice(2);
  const name = ALIASES[given] ?? given;
  try {
    if (!Object.hasOwn(commands, name)) {
      throw new UserError(format(text.unknownCommand, { name }));
    }
    return (await commands[name](args)) || 0;
  } catch (error) {
    if (error instanceof PermissionError && retryWithServiceGroup()) return 0;
    const message =
      error instanceof UserError
        ? error.message
        : error instanceof PermissionError
          ? text.permission
          : error instanceof ServiceError || error instanceof BusinessError
            ? describeError(error.bizCode)
            : (error as Error).message;
    console.error(message);
    // 網段衝突要看到是哪個網段才有辦法處理
    if (error instanceof ServiceError && error.bizCode === "B1025") {
      console.error(error.message);
    }
    return 1;
  }
};

void main().then(code => {
  process.exitCode = code;
});
