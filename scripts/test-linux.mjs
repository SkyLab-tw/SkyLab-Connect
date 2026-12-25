import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { build } from "esbuild";
import { linuxRuntime } from "./linux-bundle.mjs";

const stateDirectory = fs.mkdtempSync(path.join(tmpdir(), "skylab-linux-"));
process.env.STATE_DIRECTORY = stateDirectory;
after(() => fs.rmSync(stateDirectory, { recursive: true, force: true }));

// 測試可在任何系統上跑，所以把受測程式看到的平台固定成 linux，指令一律假造
const { outputFiles } = await build({
  stdin: {
    contents: [
      'export { default as Keeper } from "./linux/daemon/ConnectionKeeper";',
      'export { default as Sessions } from "./linux/daemon/WebSessions";',
      'export { default as LinuxWireGuard, parseIpv4Range } from "./electron/utils/LinuxWireGuard";',
      'export { default as SkyLabService } from "./electron/service/SkyLabService";',
      'export { default as BeanFactory } from "./electron/core/BeanFactory";',
      'export { default as Tunnel } from "./electron/service/WireGuardTunnelService";',
      'export { safeStorage, net } from "./linux/runtime/electron";'
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts"
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  define: { "process.platform": '"linux"' },
  plugins: [
    linuxRuntime,
    {
      name: "quiet-logger",
      setup(builder) {
        builder.onResolve({ filter: /\/core\/Logger$|^\.\/Logger$/ }, () => ({
          path: "logger",
          namespace: "fake"
        }));
        builder.onLoad({ filter: /.*/, namespace: "fake" }, () => ({
          contents:
            "export default {info(){},warn(){},error(){},debug(){},verbose(){}};"
        }));
      }
    }
  ]
});
const bundlePath = path.join(stateDirectory, "subject.cjs");
fs.writeFileSync(bundlePath, outputFiles[0].text);
const subject = await import(`file://${bundlePath.replace(/\\/g, "/")}`);
const {
  Keeper,
  Sessions,
  LinuxWireGuard,
  parseIpv4Range,
  SkyLabService,
  BeanFactory,
  Tunnel,
  safeStorage,
  net
} = subject.default ?? subject;

const MINUTE = 60_000;
const connectionFile = path.join(stateDirectory, "connection.json");
beforeEach(() => {
  mock.timers.reset();
  fs.rmSync(connectionFile, { force: true });
  fs.rmSync(path.join(stateDirectory, "web-sessions.json"), { force: true });
});

/** 假的通道：start／stop 只記錄次數並切換狀態 */
const fakeTunnel = (status = {}) => {
  const tunnel = {
    calls: [],
    failing: false,
    status: {
      running: true,
      connected: true,
      connectionError: null,
      ...status
    },
    getStatus: async () => tunnel.status,
    startTunnel: async () => {
      tunnel.calls.push("start");
      if (tunnel.failing) throw new Error("offline");
      tunnel.status = { running: true, connected: true, connectionError: null };
    },
    stopTunnel: async () => {
      tunnel.calls.push("stop");
      tunnel.status = {
        running: false,
        connected: false,
        connectionError: null
      };
    },
    refreshIfRunning: async reason => void tunnel.calls.push(reason)
  };
  return tunnel;
};
const fakeSettings = ({ token = "t", launchAtStartup = true } = {}) => ({
  get: async () => ({ launchAtStartup }),
  getToken: async () => token,
  getRefreshToken: async () => ""
});
const keeperFor = (tunnel, settings = fakeSettings()) => {
  const keeper = new Keeper(tunnel, settings);
  keeper.setWanted(true);
  return keeper;
};

test("the keeper leaves a healthy connection alone, even if a renewal failed once", async () => {
  const tunnel = fakeTunnel({ leaseRefreshErrorCode: "B1017" });
  await keeperFor(tunnel).check();
  assert.deepEqual(tunnel.calls, []);
});

for (const [name, status, calls] of [
  [
    "an expired lease",
    { running: false, connectionErrorCode: "B1013" },
    ["start"]
  ],
  [
    "a lease the server no longer knows",
    { leaseRefreshErrorCode: "B1013" },
    ["stop", "start"]
  ],
  [
    "changed server network settings",
    { connectionError: "changed", connectionErrorCode: "B1015" },
    ["stop", "start"]
  ]
]) {
  test(`the keeper reconnects after ${name}`, async () => {
    const tunnel = fakeTunnel(status);
    await keeperFor(tunnel).check();
    assert.deepEqual(tunnel.calls, calls);
  });
}

test("the keeper does not reconnect after a manual disconnect or without a login", async () => {
  const stopped = fakeTunnel({ running: false });
  const keeper = keeperFor(stopped);
  keeper.setWanted(false);
  await keeper.check();
  assert.deepEqual(stopped.calls, []);

  const signedOut = fakeTunnel({ running: false });
  await keeperFor(signedOut, fakeSettings({ token: "" })).check();
  assert.deepEqual(signedOut.calls, []);
});

test("retries back off to one minute and never give up", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const tunnel = fakeTunnel({ running: false });
  tunnel.failing = true;
  const keeper = keeperFor(tunnel);
  const attempts = [];
  for (let second = 0; second < 600; second += 5) {
    const before = tunnel.calls.length;
    await keeper.check();
    if (tunnel.calls.length > before) attempts.push(second);
    mock.timers.tick(5000);
  }
  assert.deepEqual(attempts.slice(0, 6), [0, 5, 15, 35, 75, 135]);
  assert.equal(attempts.at(-1) - attempts.at(-2), 60);
});

test("a tunnel without any response is rebuilt after five minutes, then less often", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const tunnel = fakeTunnel();
  const silent = { running: true, connected: false, connectionError: null };
  tunnel.startTunnel = async () => {
    tunnel.calls.push(Date.now());
    tunnel.status = silent;
  };
  tunnel.status = silent;
  const keeper = keeperFor(tunnel);
  const started = Date.now();
  for (let i = 0; i < (20 * MINUTE) / 5000; i++) {
    await keeper.check();
    mock.timers.tick(5000);
  }
  const rebuilt = tunnel.calls.filter(Number.isFinite).map(at => at - started);
  assert.deepEqual(rebuilt, [5 * MINUTE, 15 * MINUTE + 5000]);
});

test("waking from sleep renews the lease at once", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const tunnel = fakeTunnel();
  const keeper = keeperFor(tunnel);
  await keeper.check();
  mock.timers.tick(10 * MINUTE);
  await keeper.check();
  assert.deepEqual(tunnel.calls, ["resume"]);
});

test("a restart restores the connection; a reboot follows the startup setting", async () => {
  const restored = async (bootId, launchAtStartup, wanted = true) => {
    if (bootId !== "same") {
      fs.writeFileSync(connectionFile, JSON.stringify({ wanted, bootId }));
    }
    const keeper = new Keeper(fakeTunnel(), fakeSettings({ launchAtStartup }));
    await keeper.start();
    const result = keeper.wanted;
    keeper.stop();
    return result;
  };
  assert.equal(await restored("previous-boot", true), true);
  // 停止服務不會改掉記錄，同一次開機內再啟動要恢復，就算關掉開機自動連線
  assert.equal(await restored("same", false), true);
  assert.equal(await restored("previous-boot", false), false);
  assert.equal(await restored("previous-boot", true, false), false);
});

test("web sessions: single-use links, hashed storage, sliding expiry", () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const sessions = new Sessions();
  const token = sessions.createLoginToken("me@host.example:2222");
  const id = sessions.redeem(token);
  assert.ok(id);
  assert.equal(sessions.redeem(token), null);
  const header = `other=1; ${sessions.cookie(id).split(";")[0]}`;
  assert.equal(sessions.find(header).jump, "me@host.example:2222");
  assert.equal(sessions.find(undefined), null);
  assert.equal(sessions.find(header.replace(id, `${id}x`)), null);
  const stored = fs.readFileSync(
    path.join(stateDirectory, "web-sessions.json"),
    "utf-8"
  );
  assert.ok(!stored.includes(id));

  // 每 20 天開一次就一直有效；重新啟動服務也不用重新登入
  for (let i = 0; i < 6; i++) {
    mock.timers.tick(20 * 24 * 60 * MINUTE);
    assert.ok(new Sessions().find(header), `visit ${i}`);
  }
  mock.timers.tick(31 * 24 * 60 * MINUTE);
  assert.equal(new Sessions().find(header), null);

  const expired = sessions.createLoginToken("");
  mock.timers.tick(11 * MINUTE);
  assert.equal(sessions.redeem(expired), null);
  for (const unsafe of [
    "a@b; rm -rf /",
    "a@$(id)",
    "-oProxyCommand=x@y z",
    5
  ]) {
    const value = sessions.redeem(sessions.createLoginToken(unsafe));
    assert.equal(
      sessions.find(sessions.cookie(value)).jump,
      "",
      String(unsafe)
    );
  }
});

const CONFIG = [
  "[Interface]",
  "PrivateKey = SECRET",
  "Address = 10.250.0.2/32",
  "",
  "[Peer]",
  "PublicKey = PUBLIC",
  "Endpoint = 192.0.2.2:51820",
  "AllowedIPs = 10.10.0.0/16, 10.20.0.0/16",
  "PersistentKeepalive = 25",
  ""
].join("\n");

test("the interface is configured without exposing the private key", async () => {
  const calls = [];
  const linux = new LinuxWireGuard(async (command, args, input) => {
    calls.push([command, ...args].join(" "));
    if (input) {
      assert.match(input, /PrivateKey = SECRET/);
      assert.doesNotMatch(input, /Address/);
    }
    return "";
  });
  await linux.up(CONFIG);
  assert.ok(calls.every(call => !call.includes("SECRET")));
  assert.deepEqual(
    calls.filter(call => /route add|address add/.test(call)),
    [
      "ip -4 route add 10.10.0.0/16 dev skylab0",
      "ip -4 route add 10.20.0.0/16 dev skylab0",
      "ip -4 address add 10.250.0.2/32 dev skylab0"
    ]
  );
});

test("a failed setup leaves no interface behind", async () => {
  const calls = [];
  const linux = new LinuxWireGuard(async (command, args) => {
    calls.push(args.slice(0, 2).join(" "));
    if (command === "sh") throw new Error("Unable to parse");
    return "";
  });
  await assert.rejects(linux.up(CONFIG), /Unable to parse/);
  assert.equal(calls.at(-1), "link delete");
});

test("routes that overlap the host's own networks are refused", async () => {
  const withRoutes = routes =>
    new LinuxWireGuard(async (command, args) =>
      args.includes("show") ? routes : ""
    ).up(CONFIG);
  for (const route of [
    "10.10.4.0/24 via 192.0.2.1 dev eth0",
    "10.0.0.0/8 dev eth0",
    "10.20.0.9 dev ppp0"
  ]) {
    await assert.rejects(withRoutes(route), { bizCode: "B1025" }, route);
  }
  await withRoutes(
    "default via 192.0.2.1 dev eth0\n10.10.0.0/16 dev skylab0\n10.11.0.0/16 dev eth0\n"
  );
});

test("IPv4 ranges", () => {
  assert.deepEqual(
    parseIpv4Range("10.10.3.4/16"),
    parseIpv4Range("10.10.0.0/16")
  );
  for (const bad of [
    "fd00::/8",
    "10.0.0.0/33",
    "10.0.0.0/",
    "x",
    "10.0.0.0/8/8"
  ]) {
    assert.equal(parseIpv4Range(bad), null, bad);
  }
});

test("a renewal the server rejects as unknown is reported as expired", async () => {
  const service = new SkyLabService({});
  service.request = async () => ({ status: 409, body: "" });
  await assert.rejects(service.refreshWireGuard("device"), {
    bizCode: "B1013"
  });

  BeanFactory.setBean("SkyLabService", service);
  const tunnel = new Tunnel();
  service.getConnectionScope = async () => "scope";
  Object.assign(tunnel, {
    _lastStartTime: Date.now(),
    _activeIdentityScope: "scope",
    _activeIdentity: { deviceId: "device" }
  });
  tunnel._linux.isUp = () => true;
  tunnel._linux.latestHandshake = async () => "";
  await tunnel.refreshIfRunning("timer");
  assert.equal((await tunnel.getStatus()).leaseRefreshErrorCode, "B1013");
});

test("stored secrets are encrypted and tampering is detected", () => {
  const sealed = safeStorage.encryptString("密鑰 secret");
  assert.ok(!sealed.includes("secret"));
  assert.equal(safeStorage.decryptString(sealed), "密鑰 secret");
  sealed[sealed.length - 1] ^= 1;
  assert.throws(() => safeStorage.decryptString(sealed));
});

test("net.request sends the body and reports the real network error", async () => {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.writeHead(418).end(`${req.method} ${req.headers["x-test"]} ${body}`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const send = () =>
    new Promise((resolve, reject) => {
      const request = net.request({ method: "POST", url });
      request.setHeader("x-test", "1");
      request.on("error", reject);
      request.on("response", response => {
        let text = "";
        response.on("data", chunk => (text += chunk));
        response.on("end", () => resolve([response.statusCode, text]));
      });
      request.write("hi");
      request.end();
    });
  assert.deepEqual(await send(), [418, "POST 1 hi"]);
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await assert.rejects(send(), /ECONNREFUSED/);
});
