import dns from "dns/promises";
import fs from "fs";
import { isIP } from "net";
import { networkInterfaces } from "os";
import { BusinessError, ResponseCode } from "../core/BusinessError";

/** 執行外部程式並回傳 stdout；input 會送進 stdin */
type Exec = (
  command: string,
  args: string[],
  input?: string
) => Promise<string>;

type Ipv4Range = { start: number; end: number };

const ipv4ToNumber = (address: string): number =>
  address.split(".").reduce((total, part) => total * 256 + Number(part), 0);

/** 解析 a.b.c.d 或 a.b.c.d/n；格式不對回 null */
export const parseIpv4Range = (value: string): Ipv4Range | null => {
  const [address, prefixText = "32", ...rest] = String(value).split("/");
  if (rest.length || isIP(address) !== 4 || !/^\d{1,2}$/.test(prefixText)) {
    return null;
  }
  const prefix = Number(prefixText);
  if (prefix > 32) return null;
  const size = 2 ** (32 - prefix);
  const start = Math.floor(ipv4ToNumber(address) / size) * size;
  return { start, end: start + size - 1 };
};

const overlaps = (a: Ipv4Range, b: Ipv4Range) =>
  a.start <= b.end && b.start <= a.end;

/** /proc/net/tcp 的位址是小端序十六進位，例如 0100007F＝127.0.0.1 */
const procAddress = (hex: string): string =>
  (hex.match(/../g) ?? [])
    .reverse()
    .map(byte => parseInt(byte, 16))
    .join(".");

/**
 * Linux 的 WireGuard 通道：用核心內建的 WireGuard，經 ip 與 wg 指令設定。
 * 呼叫端要有 CAP_NET_ADMIN（背景服務由 systemd 給）；私鑰只經 stdin 傳給 wg，不寫暫存檔。
 */
class LinuxWireGuard {
  /** Linux 介面名稱上限 15 字元，且習慣小寫 */
  public static readonly INTERFACE = "skylab0";
  private readonly _exec: Exec;

  constructor(exec: Exec) {
    this._exec = exec;
  }

  async ensureInstalled(): Promise<void> {
    for (const [command, args] of [
      ["ip", ["-V"]],
      ["wg", ["--version"]]
    ] as const) {
      try {
        await this._exec(command, [...args]);
      } catch (error) {
        throw new BusinessError(
          ResponseCode.WIREGUARD_NOT_INSTALLED,
          `${command}: ${(error as Error).message}`
        );
      }
    }
  }

  /** 位址是 up() 倒數第二步才加上的，看得到位址就代表介面已設定好；不必另開程式查詢 */
  isUp(): boolean {
    return !!networkInterfaces()[LinuxWireGuard.INTERFACE]?.length;
  }

  async up(config: string): Promise<void> {
    const { address, allowedIps, endpoint, setconf } = this._parse(config);
    await this._assertNoConflict(address, allowedIps, endpoint);
    // 上次異常結束可能留下還沒設好位址的介面，isUp() 看不到
    await this.down();
    const device = LinuxWireGuard.INTERFACE;
    try {
      await this._exec("ip", [
        "link",
        "add",
        "dev",
        device,
        "type",
        "wireguard"
      ]);
      // Node 給子程序的 stdin 是 socket，不能經 /dev/stdin 重新開啟；用 cat 轉成一般的 pipe
      await this._exec(
        "sh",
        ["-c", 'cat | wg setconf "$1" /dev/stdin', "sh", device],
        setconf
      );
      await this._exec("ip", ["link", "set", "dev", device, "up"]);
      for (const range of allowedIps) {
        await this._exec("ip", ["-4", "route", "add", range, "dev", device]);
      }
      await this._exec("ip", ["-4", "address", "add", address, "dev", device]);
    } catch (error) {
      await this.down();
      throw error;
    }
  }

  /** 刪掉介面，核心會一併移除位址與路由；介面不存在時不算錯 */
  async down(): Promise<void> {
    try {
      await this._exec("ip", [
        "link",
        "delete",
        "dev",
        LinuxWireGuard.INTERFACE
      ]);
    } catch (error) {
      if (!/Cannot find device/i.test((error as Error).message)) throw error;
    }
  }

  latestHandshake(): Promise<string> {
    return this._exec("wg", [
      "show",
      LinuxWireGuard.INTERFACE,
      "latest-handshakes"
    ]);
  }

  private _parse(config: string) {
    const values = (key: string) =>
      [...config.matchAll(new RegExp(`^${key} = (.+)$`, "gm"))].map(m => m[1]);
    const address = values("Address")[0];
    const allowedIps = (values("AllowedIPs")[0] ?? "").split(", ");
    if (
      !parseIpv4Range(address) ||
      !allowedIps.every(range => parseIpv4Range(range))
    ) {
      throw new BusinessError(
        ResponseCode.WIREGUARD_START_FAILED,
        "Only IPv4 tunnel addresses and routes are supported on Linux."
      );
    }
    return {
      address,
      allowedIps,
      endpoint: values("Endpoint")[0] ?? "",
      // Address 是 wg-quick 的擴充欄位，wg setconf 不認得
      setconf: config.replace(/^Address = .+\n/m, "")
    };
  }

  /**
   * 無桌面主機多半靠 SSH 管理，路由蓋掉管理者的來源網段就再也連不進去，
   * 所以 VM 網段跟這台主機現有的網路有任何重疊都拒絕啟動（預設路由除外）。
   */
  private async _assertNoConflict(
    tunnelAddress: string,
    allowedIps: string[],
    endpoint: string
  ): Promise<void> {
    const ranges = allowedIps.map(value => ({
      value,
      range: parseIpv4Range(value)!
    }));
    const check = (value: string, description: string) => {
      const used = parseIpv4Range(value);
      if (!used) return;
      const conflict = ranges.find(({ range }) => overlaps(range, used));
      if (conflict) {
        throw new BusinessError(
          ResponseCode.ROUTE_CONFLICT,
          `${conflict.value} overlaps ${description} ${value}.`
        );
      }
    };

    for (const [name, addresses] of Object.entries(networkInterfaces())) {
      if (name === LinuxWireGuard.INTERFACE) continue;
      for (const item of addresses ?? []) {
        if (item.family === "IPv4") check(item.address, `${name} address`);
      }
    }
    const routes = await this._exec("ip", ["-4", "route", "show"]);
    for (const line of routes.split("\n")) {
      const [destination, ...rest] = line.trim().split(/\s+/);
      const device = rest[rest.indexOf("dev") + 1];
      if (!destination || destination === "default") continue;
      if (device === LinuxWireGuard.INTERFACE) continue;
      check(destination, "existing route");
    }
    const host = endpoint.replace(/:\d+$/, "");
    if (!host.startsWith("[")) {
      const resolved = await dns
        .lookup(host, { family: 4 })
        .then(result => result.address)
        .catch(() => null); // 查不到就交給 wg setconf 回報
      if (resolved) check(resolved, "the Gateway endpoint");
    }
    for (const peer of this._establishedPeers(tunnelAddress.split("/")[0])) {
      check(peer, "an open connection from");
    }
  }

  /** 目前已建立的 TCP 連線對端（例如管理者的 SSH）；排除原本就走通道的連線 */
  private _establishedPeers(tunnelAddress: string): string[] {
    let table: string;
    try {
      table = fs.readFileSync("/proc/net/tcp", "utf-8");
    } catch {
      return [];
    }
    return table
      .split("\n")
      .slice(1)
      .map(line => line.trim().split(/\s+/))
      .filter(
        ([, local, , state]) =>
          state === "01" && procAddress(local.split(":")[0]) !== tunnelAddress
      )
      .map(([, , remote]) => procAddress(remote.split(":")[0]));
  }
}

export default LinuxWireGuard;
