/**
 * Linux 安裝包測試：用 install.sh 真的裝進系統，跑過登入、連線、當機恢復、升級與移除。
 * 會安裝並移除套件、建立帳號與網路介面，只能在用完即丟的機器執行（CI 或容器）。
 * 用法（root，且系統以 systemd 開機）：
 *   SKYLAB_DISPOSABLE_MACHINE=1 node scripts/test-linux-package.mjs <安裝包所在目錄>
 */
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { startMockBackend } from "./fixtures/mock-backend.mjs";
import { startMockGateway } from "./fixtures/mock-gateway.mjs";

if (!process.env.SKYLAB_DISPOSABLE_MACHINE || process.getuid?.() !== 0) {
  console.error(
    "This test installs and removes packages. Run it as root on a disposable machine with SKYLAB_DISPOSABLE_MACHINE=1."
  );
  process.exit(1);
}

const packages = path.resolve(process.argv[2] ?? "release");
const arch = process.arch === "arm64" ? "arm64" : "amd64";
const type = spawnSync("dpkg", ["--version"]).error ? "rpm" : "deb";
const packageFile = `SkyLab-Connect-linux-${arch}.${type}`;
const USER = "skylab-tester";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "skylab-package-"));
const run = promisify(execFile);
let backend, gateway, downloads, checksums, installerUrl;

const until = async (check, description, timeout = 30_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out: ${description}`);
};
const execute = async (command, args, options) => {
  try {
    const { stdout, stderr } = await run(command, args, {
      timeout: 240_000,
      ...options
    });
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    return { code: error.code ?? 1, output: error.stdout + error.stderr };
  }
};
/** 跟使用者一樣從 stdin 執行安裝程式 */
const install = (...args) =>
  execute("sh", [
    "-c",
    'curl -fsSL "$0/install.sh" | sh -s -- "$@"',
    installerUrl,
    ...args
  ]);
/** 一般使用者，不經 sudo */
const skylab = (...args) =>
  execute("runuser", ["-u", USER, "--", "skylab", ...args]);
const status = async () => {
  const { output } = await skylab("status", "--json");
  return output.startsWith("{") ? JSON.parse(output) : {};
};
const service = property =>
  execFileSync(
    "systemctl",
    ["show", "-P", property, "skylab-connect.service"],
    { encoding: "utf-8" }
  ).trim();
const interfaceExists = () => !!os.networkInterfaces().skylab0;
const reinstall = () =>
  type === "deb"
    ? execute("dpkg", ["-i", path.join(packages, packageFile)])
    : execute("rpm", ["-U", "--force", path.join(packages, packageFile)]);

before(async () => {
  process.env.LANG = "C.UTF-8";
  delete process.env.LC_ALL;
  execFileSync("useradd", ["--create-home", USER]);
  process.env.SUDO_USER = USER;
  const digest = createHash("sha256")
    .update(fs.readFileSync(path.join(packages, packageFile)))
    .digest("hex");
  checksums = `${digest} *${packageFile}\n`;
  downloads = http.createServer((req, res) => {
    if (req.url === "/SHA256SUMS.txt") return res.end(checksums);
    const file = path.join(packages, path.basename(req.url));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => downloads.listen(0, "127.0.0.1", resolve));
  installerUrl = `http://127.0.0.1:${downloads.address().port}`;
  process.env.SKYLAB_DOWNLOAD_URL = installerUrl;
});
after(() => {
  gateway?.close();
  backend?.close();
  downloads?.close();
  spawnSync("userdel", ["-r", USER]);
  fs.rmSync(work, { recursive: true, force: true });
});

test("a damaged download is never installed", async () => {
  const correct = checksums;
  checksums = `${"0".repeat(64)} *${packageFile}\n`;
  const result = await install();
  checksums = correct;
  assert.notEqual(result.code, 0);
  assert.match(result.output, /Checksum mismatch/);
  assert.equal(fs.existsSync("/usr/bin/skylab"), false);
});

test("one command installs everything and starts the service", async () => {
  const result = await install();
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Next: skylab up --server/);
  assert.equal(service("ActiveState"), "active");
  assert.equal(service("UnitFileState"), "enabled");
  const uid = fs.statSync(`/proc/${service("MainPID")}`).uid;
  assert.equal(
    String(uid),
    execFileSync("id", ["-u", "skylab-connect"], { encoding: "utf-8" }).trim()
  );
  assert.equal(fs.statSync("/var/lib/skylab-connect").mode & 0o777, 0o700);
  assert.match(
    execFileSync("id", ["-nG", USER], { encoding: "utf-8" }),
    /\bskylab-connect\b/
  );
});

test("running it again sets the server and keeps the installation", async () => {
  gateway = startMockGateway(work);
  backend = await startMockBackend(gateway);
  const result = await install("--server", backend.url);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Next: skylab up\n/);
  assert.equal((await skylab("config", "server")).output.trim(), backend.url);
});

test("the user who installed it connects without sudo", async () => {
  backend.state.approved = true;
  const up = await skylab("up");
  assert.equal(up.code, 0, up.output);
  const greeting = await new Promise((resolve, reject) => {
    const connection = net.connect(22, "10.10.0.5");
    connection.on("data", data => resolve(String(data)));
    connection.on("error", reject);
  });
  assert.equal(greeting, "hello from vm");
  await until(async () => (await status()).connected, "handshake");
  const doctor = await skylab("doctor");
  assert.equal(doctor.code, 0, doctor.output);

  // 安裝當下已開著的終端機還沒有新群組，也要能直接使用
  const stale = await execute("setpriv", [
    `--reuid=${USER}`,
    `--regid=${USER}`,
    "--clear-groups",
    ...["skylab", "config", "server"]
  ]);
  assert.equal(stale.output.trim(), backend.url);
  // 沒被加入群組的帳號不能控制連線
  const stranger = await execute("setpriv", [
    "--reuid=65534",
    "--regid=65534",
    "--clear-groups",
    ...["skylab", "status"]
  ]);
  assert.equal(stranger.code, 1);
  assert.match(stranger.output, /usermod -aG skylab-connect/);
});

test("the web interface is part of the package", async () => {
  const { output } = await skylab("web", "--no-open");
  const link = output.match(/http:\/\/127\.0\.0\.1:3345\/auth\?token=\S+/)[0];
  const signedIn = await fetch(link, { redirect: "manual" });
  const cookie = signedIn.headers.get("set-cookie").split(";")[0];
  const page = await fetch("http://127.0.0.1:3345/", { headers: { cookie } });
  const html = await page.text();
  assert.match(html, /<script src="\/bridge\.js">/);
  const script = html.match(/<script type="module"[^>]* src="([^"]+)"/)[1];
  for (const file of ["/bridge.js", script]) {
    const url = new URL(file, "http://127.0.0.1:3345/");
    assert.equal((await fetch(url, { headers: { cookie } })).status, 200);
  }
});

test("a crash is repaired by systemd", async () => {
  const pid = service("MainPID");
  process.kill(Number(pid), "SIGKILL");
  await until(() => !interfaceExists(), "interface cleanup");
  await until(async () => (await status()).running, "reconnect");
  assert.notEqual(service("MainPID"), pid);
});

test("an upgrade keeps the sign-in, the connection and the admin's choice", async () => {
  const pid = service("MainPID");
  let result = await reinstall();
  assert.equal(result.code, 0, result.output);
  assert.notEqual(service("MainPID"), pid);
  await until(async () => (await status()).running, "reconnect");
  assert.equal(service("UnitFileState"), "enabled");

  execFileSync("systemctl", ["disable", "-q", "--now", "skylab-connect"]);
  result = await reinstall();
  assert.equal(result.code, 0, result.output);
  assert.equal(service("UnitFileState"), "disabled");
  assert.equal(service("ActiveState"), "inactive");
  execFileSync("systemctl", ["enable", "-q", "--now", "skylab-connect"]);
  await until(async () => (await status()).running, "reconnect");
});

test("removing it revokes access and leaves nothing running", async () => {
  const [command, ...args] =
    type === "deb"
      ? ["dpkg", "--remove", "skylab-connect"]
      : ["rpm", "-e", "skylab-connect"];
  const removed = await execute(command, args);
  assert.equal(removed.code, 0, removed.output);
  assert.equal(interfaceExists(), false);
  assert.equal(backend.state.leases.size, 0);
  assert.equal(service("LoadState"), "not-found");
  for (const file of [
    "/usr/bin/skylab",
    "/usr/lib/skylab-connect",
    "/usr/libexec/skylab-connect",
    "/usr/share/doc/skylab-connect"
  ]) {
    assert.equal(fs.existsSync(file), false, file);
  }
  assert.equal(fs.existsSync("/var/lib/skylab-connect"), true);
  if (type === "deb") {
    const purged = await execute("dpkg", ["--purge", "skylab-connect"]);
    assert.equal(purged.code, 0, purged.output);
    assert.equal(fs.existsSync("/var/lib/skylab-connect"), false);
  }
});
