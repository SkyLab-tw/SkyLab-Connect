import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ip = (...args) => execFileSync("ip", args, { encoding: "utf-8" });
const inGateway = (...args) => ["netns", "exec", "gateway", ...args];

/**
 * 用另一個 network namespace 模擬 Gateway 與 VM，走真的核心 WireGuard（需要 root）：
 * 主機 192.0.2.1 ── veth ── 192.0.2.2 Gateway（wg0 10.250.0.1）── VM 10.10.0.5
 * 回傳值可直接交給 startMockBackend。
 */
export const startMockGateway = work => {
  ip("netns", "add", "gateway");
  ip(
    ...["link", "add", "host0", "type", "veth"],
    ...["peer", "name", "gw0", "netns", "gateway"]
  );
  ip("address", "add", "192.0.2.1/24", "dev", "host0");
  ip("link", "set", "host0", "up");
  const gateway = (...args) => ip("-n", "gateway", ...args);
  gateway("link", "set", "lo", "up");
  gateway("address", "add", "192.0.2.2/24", "dev", "gw0");
  gateway("link", "set", "gw0", "up");
  gateway("link", "add", "wg0", "type", "wireguard");
  const keyFile = path.join(work, "gateway.key");
  fs.writeFileSync(keyFile, execFileSync("wg", ["genkey"]), { mode: 0o600 });
  const wgSet = (...args) => ip(...inGateway("wg", "set", "wg0", ...args));
  wgSet("private-key", keyFile, "listen-port", "51820");
  gateway("address", "add", "10.250.0.1/16", "dev", "wg0");
  gateway("address", "add", "10.10.0.5/32", "dev", "lo");
  gateway("link", "set", "wg0", "up");
  const gatewayKey = ip(...inGateway("wg", "show", "wg0", "public-key")).trim();
  const machine = spawn(
    "ip",
    inGateway(
      process.execPath,
      "-e",
      `for (const port of [22, 3389])
        require("net").createServer(s => s.end("hello from vm")).listen(port, "10.10.0.5");`
    ),
    { stdio: "inherit" }
  );

  let peer = null;
  return {
    lease: {
      mode: "wireguard",
      interface_name: "SkyLab",
      interface_address: "10.250.0.2/32",
      gateway_public_key: gatewayKey,
      endpoint: "192.0.2.2:51820",
      allowed_ips: ["10.10.0.0/16"],
      persistent_keepalive: 25,
      expires_in: 28800,
      connections: ["ssh", "rdp"].map(service => ({
        vmid: 101,
        name: "linux-lab",
        service,
        host: "10.10.0.5",
        port: service === "ssh" ? 22 : 3389
      }))
    },
    onPeer: publicKey => {
      if (peer) wgSet("peer", peer, "remove");
      peer = publicKey;
      if (peer) wgSet("peer", peer, "allowed-ips", "10.250.0.2/32");
    },
    close: () => {
      machine.kill();
      ip("netns", "delete", "gateway"); // veth 與 wg0 會一起消失
    }
  };
};
