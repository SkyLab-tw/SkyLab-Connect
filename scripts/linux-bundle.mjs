import { cp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** electron/ 底下的程式改用 linux/runtime 的替身，桌面版原始碼不必分兩份 */
const alias = {
  electron: path.join(root, "linux/runtime/electron.ts"),
  "electron-log": path.join(root, "linux/runtime/electronLog.ts")
};
export const linuxRuntime = {
  name: "linux-runtime",
  setup(builder) {
    builder.onResolve({ filter: /^electron(-log)?$/ }, args => ({
      path: alias[args.path]
    }));
  }
};

/** 網頁介面沿用桌面版建置好的 dist，只在最前面多載入一支 bridge.js */
export const bundleWeb = async outdir => {
  const dist = path.join(root, "dist");
  await cp(dist, outdir, { recursive: true });
  await cp(
    path.join(root, "THIRD_PARTY_NOTICES.txt"),
    path.join(outdir, "THIRD_PARTY_NOTICES.txt")
  );
  await build({
    absWorkingDir: root,
    entryPoints: { bridge: "linux/web/bridge.ts" },
    outdir,
    bundle: true,
    minify: true,
    platform: "browser",
    target: "es2022"
  });
  const page = path.join(outdir, "index.html");
  const html = await readFile(page, "utf-8");
  const injected = html.replace(
    /<script type="module"/,
    '<script src="/bridge.js"></script>\n    $&'
  );
  if (injected === html) throw new Error("dist/index.html has no entry script");
  await writeFile(page, injected);
};

/**
 * 產出 skylabd.js（背景服務）、skylab.js（CLI）與 web/（網頁介面，需先 npm run build），
 * 都不需要 node_modules。
 */
export const bundleLinux = async (outdir, { web = true } = {}) => {
  await build({
    absWorkingDir: root,
    entryPoints: {
      skylabd: "linux/daemon/index.ts",
      skylab: "linux/cli/index.ts"
    },
    outdir,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "cjs",
    legalComments: "none",
    plugins: [linuxRuntime]
  });
  if (web) await bundleWeb(path.join(outdir, "web"));
};
