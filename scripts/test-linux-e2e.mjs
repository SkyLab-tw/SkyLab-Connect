/**
 * Linux 端對端測試：真的核心 WireGuard、真的背景服務與 CLI，後端與 Gateway 則是模擬的。
 * 全部在獨立的 network／mount namespace 裡進行，不會動到這台電腦的網路與檔案。
 * 需要：ip、wg、unshare。SKYLAB_BUNDLE_DIR 可指定已建置的程式，沒有就現場建置。
 */
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { startMockBackend } from "./fixtures/mock-backend.mjs";

const ISOLATED = "SKYLAB_E2E_ISOLATED";
if (!process.env[ISOLATED]) {
  if (process.platform !== "linux") {
    console.error("The end-to-end test needs Linux (WSL works too).");
    process.exit(1);
  }
  const { status } = spawnSync(
    "unshare",
    [
      process.getuid() === 0 ? "-nm" : "-Urnm",
      process.execPath,
      ...process.argv.slice(1)
    ],
    { stdio: "inherit", env: { ...process.env, [ISOLATED]: "1" } }
  );
  process.exit(status ?? 1);
}

const run = promisify(execFile);
const ip = (...args) => execFileSync("ip", args, { encoding: "utf-8" });
const inGateway = (...args) => ["netns", "exec", "gateway", ...args];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "skylab-e2e-"));
const bundle = process.env.SKYLAB_BUNDLE_DIR || path.join(work, "bundle");
const environment = {
  ...process.env,
  LANG: "en_US.UTF-8",
  LC_ALL: "",
  DISPLAY: "",
  WAYLAND_DISPLAY: "",
  SSH_CONNECTION: "203.0.113.9 50000 198.51.100.7 2222",
  STATE_DIRECTORY: path.join(work, "state"),
  RUNTIME_DIRECTORY: path.join(work, "run"),
  SKYLAB_WEB_PORT: "3345",
  PATH: `${path.join(work, "bin")}:${process.env.PATH}`
};
let backend, daemon, machine;

const until = async (check, description, timeout = 25_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out: ${description}`);
};
const skylab = async (...args) => {
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      [path.join(bundle, "skylab.js"), ...args],
      { env: environment, timeout: 40_000 }
    );
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    return { code: error.code, output: error.stdout + error.stderr };
  }
};
const status = async () =>
  JSON.parse((await skylab("status", "--json")).output);
const startDaemon = async () => {
  daemon = spawn(process.execPath, [path.join(bundle, "skylabd.js")], {
    env: environment,
    stdio: ["ignore", "ignore", "inherit"]
  });
  await until(
    async () => (await skylab("status")).output.startsWith("Status"),
    "background service"
  );
};
const stopDaemon = async signal => {
  const exited = new Promise(resolve => daemon.once("exit", resolve));
  daemon.kill(signal);
  await exited;
};
const interfaceExists = () => !!os.networkInterfaces().skylab0;
const web = (pathname, { method = "GET", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: 3345, path: pathname, method, headers },
      async res => {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          text: Buffer.concat(chunks).toString("utf-8")
        });
      }
    );
    req.on("error", reject);
    req.end(body);
  });

before(async () => {
  for (const directory of ["state", "run", "bin"]) {
    fs.mkdirSync(path.join(work, directory));
  }
  if (!process.env.SKYLAB_BUNDLE_DIR) {
    const { bundleLinux } = await import("./linux-bundle.mjs");
    await bundleLinux(bundle, { web: false });
  }
  fs.mkdirSync(path.join(bundle, "web"), { recursive: true });
  // 假的 ssh：印出收到的參數
  fs.writeFileSync(
    path.join(work, "bin", "ssh"),
    '#!/bin/sh\necho "ssh $*"\nexit 7\n',
    { mode: 0o755 }
  );

  // 主機 192.0.2.1 ── veth ── 192.0.2.2 Gateway（wg0 10.250.0.1）── VM 10.10.0.5
  execFileSync("mount", ["-t", "tmpfs", "tmpfs", "/run"]);
  ip("link", "set", "lo", "up");
  ip("netns", "add", "gateway");
  ip(
    "link",
    "add",
    "host0",
    "type",
    "veth",
    "peer",
    "name",
    "gw0",
    "netns",
    "gateway"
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
  ip(
    ...inGateway(
      "wg",
      "set",
      "wg0",
      "private-key",
      keyFile,
      "listen-port",
      "51820"
    )
  );
  gateway("address", "add", "10.250.0.1/16", "dev", "wg0");
  gateway("address", "add", "10.10.0.5/32", "dev", "lo");
  gateway("link", "set", "wg0", "up");
  const gatewayKey = ip(...inGateway("wg", "show", "wg0", "public-key")).trim();
  machine = spawn(
    "ip",
    inGateway(
      process.execPath,
      "-e",
      `
    for (const port of [22, 3389])
      require("net").createServer(s => s.end("hello from vm")).listen(port, "10.10.0.5");
  `
    ),
    { stdio: "inherit" }
  );

  let peer = null;
  backend = await startMockBackend({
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
      if (peer) ip(...inGateway("wg", "set", "wg0", "peer", peer, "remove"));
      peer = publicKey;
      if (peer) {
        ip(
          ...inGateway(
            "wg",
            "set",
            "wg0",
            "peer",
            peer,
            "allowed-ips",
            "10.250.0.2/32"
          )
        );
      }
    }
  });
  await startDaemon();
});
after(async () => {
  if (daemon?.exitCode === null && daemon.signalCode === null) {
    await stopDaemon("SIGKILL");
  }
  machine?.kill();
  backend?.close();
  fs.rmSync(work, { recursive: true, force: true });
});

test("a fresh install explains what to do next", async () => {
  const current = await status();
  assert.equal(current.connected, false);
  assert.equal(current.loggedIn, false);
  const up = await skylab("up");
  assert.equal(up.code, 1);
  assert.match(up.output, /--server/);
  assert.equal((await skylab("doctor")).code, 1);
});

test("up signs in with a device code and really reaches the machine", async () => {
  setTimeout(() => {
    backend.state.approved = true;
  }, 1500);
  const up = await skylab("up", "--server", backend.url);
  assert.equal(up.code, 0, up.output);
  assert.ok(up.output.includes(`${backend.url}/login?device_code=code-`));
  assert.ok(interfaceExists());
  const socket = await import("node:net");
  const greeting = await new Promise((resolve, reject) => {
    const connection = socket.connect(22, "10.10.0.5");
    connection.on("data", data => resolve(String(data)));
    connection.on("error", reject);
  });
  assert.equal(greeting, "hello from vm");
  const current = await until(async () => {
    const value = await status();
    return value.connected && value;
  }, "handshake");
  assert.equal(current.interface, "skylab0");
  assert.equal(current.autoReconnect, true);
  assert.equal((await skylab("status")).code, 0);
  assert.equal((await skylab("doctor")).code, 0);
});

test("credentials are readable only by the service account", () => {
  const files = fs
    .readdirSync(environment.STATE_DIRECTORY, {
      recursive: true,
      withFileTypes: true
    })
    .filter(entry => entry.isFile());
  assert.ok(files.some(entry => entry.name === "secret.key"));
  assert.ok(backend.state.refreshTokens.size);
  for (const entry of files) {
    const file = path.join(entry.parentPath, entry.name);
    assert.equal(fs.statSync(file).mode & 0o077, 0, file);
    const content = fs.readFileSync(file, "latin1");
    for (const secret of backend.state.refreshTokens) {
      assert.ok(!content.includes(secret), file);
    }
  }
  const socket = path.join(environment.RUNTIME_DIRECTORY, "skylab.sock");
  assert.equal(fs.statSync(socket).mode & 0o777, 0o660);
});

test("list, ssh, rdp and extend work from the terminal", async () => {
  const list = JSON.parse((await skylab("list", "--json")).output);
  assert.deepEqual(
    list.map(item => [item.vmid, item.services]),
    [
      [101, ["ssh", "rdp"]],
      [102, []]
    ]
  );
  assert.match((await skylab("list")).output, /101 +linux-lab/);

  const ssh = await skylab(
    "ssh",
    "linux",
    "-l",
    "student",
    "--",
    "uptime",
    "-p"
  );
  assert.equal(ssh.code, 7, ssh.output); // ssh 的結束碼原樣傳回
  assert.match(
    ssh.output,
    /^ssh -o StrictHostKeyChecking=accept-new -o HostKeyAlias=skylab-[a-f0-9]{64} -o CheckHostIP=no -p 22 student@10\.10\.0\.5 uptime -p\n$/
  );
  assert.equal(
    (await skylab("ssh", "student@101")).output,
    ssh.output.replace(" uptime -p", "")
  );
  assert.match((await skylab("ssh", "linux", "-l", "a;b")).output, /username/i);
  assert.match((await skylab("ssh", "102")).output, /no SSH connection/);
  assert.match((await skylab("ssh", "nope")).output, /No such machine/);

  const rdp = await skylab("rdp", "101");
  assert.equal(rdp.code, 0, rdp.output);
  assert.match(
    rdp.output,
    /ssh -N -L 13389:10\.10\.0\.5:3389 -p 2222 \S+@198\.51\.100\.7\n/
  );
  assert.match((await skylab("extend", "101")).output, /60 minutes/);
});

test("the web interface needs a one-time link and stays in sync", async () => {
  assert.equal((await web("/")).status, 401);
  assert.equal((await web("/api/events")).status, 401);
  const { output } = await skylab("web");
  assert.match(output, /ssh -N -L 3345:127\.0\.0\.1:3345 -p 2222 /);
  const link = output.match(/http:\/\/127\.0\.0\.1:3345(\/auth\?token=\S+)/)[1];
  const signedIn = await web(link);
  assert.equal(signedIn.status, 303);
  assert.equal((await web(link)).status, 401); // 只能用一次
  const [cookie] = signedIn.headers["set-cookie"][0].split(";");
  assert.match(signedIn.headers["set-cookie"][0], /HttpOnly; SameSite=Strict/);

  const ipc = (channel, args, headers = {}) =>
    web("/api/ipc", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: "http://127.0.0.1:3345",
        "Content-Type": "application/json",
        ...headers
      },
      body: JSON.stringify({ channel, args })
    });
  assert.equal(
    (await ipc("tunnel/stop", null, { Origin: "http://localhost:8080" }))
      .status,
    403
  );
  assert.equal(
    (await ipc("tunnel/stop", null, { Host: "evil.example" })).status,
    403
  );
  assert.equal(
    (await ipc("tunnel/stop", null, { "Content-Type": "text/plain" })).status,
    415
  );
  assert.equal((await ipc("nope")).status, 404);
  assert.equal(
    (
      await web("/api/web-login", {
        method: "POST",
        headers: { Cookie: cookie, Origin: "http://127.0.0.1:3345" }
      })
    ).status,
    404
  );
  assert.equal((await status()).running, true);

  const ssh = JSON.parse(
    (await ipc("system/openSsh", { vmid: 101, username: "student" })).text
  );
  assert.equal(ssh.data.args.at(-1), "student@10.10.0.5");
  assert.match(ssh.data.jump, /@198\.51\.100\.7:2222$/);
  const other = JSON.parse(
    (await ipc("system/openRdp", { host: "192.0.2.2", port: 22 })).text
  );
  assert.notEqual(other.bizCode, "A1000");

  // CLI 的操作即時出現在網頁；反過來也一樣
  const events = [];
  const stream = http.get(
    {
      host: "127.0.0.1",
      port: 3345,
      path: "/api/events",
      headers: { Cookie: cookie }
    },
    res => res.on("data", chunk => events.push(String(chunk)))
  );
  stream.on("error", () => {});
  await until(() => events.length, "event stream");
  assert.equal((await skylab("down")).code, 0);
  await until(
    () =>
      events
        .join("")
        .match(/"channel":"tunnel:watch","payload":\{[^\n]*"running":false/),
    "tunnel status event"
  );
  assert.equal(interfaceExists(), false);
  assert.equal((await status()).autoReconnect, false);
  assert.equal(JSON.parse((await ipc("tunnel/start")).text).bizCode, "A1000");
  assert.equal((await status()).running, true);
  stream.destroy();

  await skylab("web", "--revoke");
  assert.equal((await ipc("tunnel/getStatus")).status, 401);
});

test("a lost interface is rebuilt without anyone asking", async () => {
  ip("link", "delete", "skylab0");
  await until(interfaceExists, "automatic reconnect");
  await until(async () => (await status()).running, "running again");
});

test("the connection survives a crash and a service restart", async () => {
  await stopDaemon("SIGKILL");
  assert.ok(interfaceExists()); // 當掉時介面會留在系統上
  await startDaemon();
  await until(async () => (await status()).running, "reconnect after a crash");

  await stopDaemon("SIGTERM");
  assert.equal(interfaceExists(), false);
  assert.equal(backend.state.leases.size, 0); // 正常停止會撤銷授權
  await startDaemon();
  await until(
    async () => (await status()).running,
    "reconnect after a restart"
  );
});

test("a network that would cut the host off is refused", async () => {
  await skylab("down");
  ip("link", "add", "lan0", "type", "dummy");
  ip("address", "add", "10.10.200.1/24", "dev", "lan0");
  ip("link", "set", "lan0", "up");
  const up = await skylab("up");
  assert.equal(up.code, 1);
  assert.match(up.output, /overlaps/);
  assert.match(up.output, /10\.10\.200\.1/);
  assert.equal(interfaceExists(), false);
  ip("link", "delete", "lan0");
  // 衝突排除後，背景自己連上
  await until(
    async () => (await status()).running,
    "connect after the conflict",
    40_000
  );
});

test("logout removes the tunnel and stays signed out", async () => {
  assert.equal((await skylab("logout")).code, 0);
  assert.equal(interfaceExists(), false);
  const current = await status();
  assert.equal(current.loggedIn, false);
  assert.equal(current.autoReconnect, false);
  backend.state.approved = false;
  backend.state.denied = true;
  const up = await skylab("up");
  assert.equal(up.code, 1);
  assert.match(up.output, /cancelled/);
});
