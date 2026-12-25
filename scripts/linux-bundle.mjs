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

/** 產出 skylabd.js（背景服務）與 skylab.js（CLI），各自是不需要 node_modules 的單一檔案 */
export const bundleLinux = outdir =>
  build({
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
