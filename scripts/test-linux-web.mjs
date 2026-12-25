import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import electron from "electron";
import { build } from "esbuild";
import { bundleWeb, linuxRuntime } from "./linux-bundle.mjs";

/* 網頁介面的實測：真的 HTTP 服務、真的畫面（dist，需先 npm run build），只有 WireGuard 與後端是假的 */
const testDir = await mkdtemp(path.join(tmpdir(), "skylab-web-test-"));
const env = {
  ...process.env,
  SKYLAB_WEB_TEST_DIR: testDir,
  STATE_DIRECTORY: path.join(testDir, "state")
};
delete env.ELECTRON_RUN_AS_NODE;
try {
  await cp(
    "scripts/fixtures/mock-backend.mjs",
    path.join(testDir, "mock-backend.mjs")
  );
  await bundleWeb(path.join(testDir, "web"));
  await build({
    stdin: {
      contents: [
        'export { default as HttpApi } from "./linux/daemon/HttpApi";',
        'export { default as IpcDispatcher } from "./linux/daemon/IpcDispatcher";',
        'export { default as Keeper } from "./linux/daemon/ConnectionKeeper";',
        'export { default as Sessions } from "./linux/daemon/WebSessions";',
        'export { default as BeanFactory } from "./electron/core/BeanFactory";',
        'export { default as registerBeans } from "./electron/core/registerBeans";'
      ].join("\n"),
      resolveDir: process.cwd(),
      loader: "ts"
    },
    outfile: path.join(testDir, "service.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    define: { "process.platform": '"linux"' },
    plugins: [linuxRuntime]
  });
  // 避免 Electron 往上找到其他專案的 package.json
  await writeFile(path.join(testDir, "package.json"), "{}");
  const child = spawn(electron, ["scripts/fixtures/linux-web.cjs"], {
    env,
    stdio: "inherit",
    windowsHide: true
  });
  const timeout = setTimeout(() => child.kill(), 60_000);
  const [code] = await once(child, "exit");
  clearTimeout(timeout);
  if (code !== 0) throw new Error(`Web interface test exited ${code}`);
} finally {
  await rm(testDir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100
  });
}
