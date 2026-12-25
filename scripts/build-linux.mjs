/**
 * 建置 Linux 安裝包（deb、rpm；amd64、arm64），輸出到 release/<version>/。
 * 需先 npm run build。可在 Linux 或 Windows 執行；用法：node scripts/build-linux.mjs [amd64] [arm64]
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleLinux } from "./linux-bundle.mjs";

const NODE_VERSION = "24.24.0";
const NFPM_VERSION = "2.49.2";
/** 升級版本時一併更新：nodejs.org 的 SHASUMS256.txt 與 nfpm release 的 checksums.txt */
const NODE_ARCHIVES = {
  amd64: {
    name: `node-v${NODE_VERSION}-linux-x64`,
    sha256: "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937"
  },
  arm64: {
    name: `node-v${NODE_VERSION}-linux-arm64`,
    sha256: "b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8"
  }
};
const NFPM_ARCHIVES = {
  "linux-x64": {
    name: `nfpm_${NFPM_VERSION}_Linux_x86_64.tar.gz`,
    sha256: "494554fc9105c0bcea5c5e8e6cb9b4ac155ff5b22f27501c9e9e8d8803ca1c15"
  },
  "linux-arm64": {
    name: `nfpm_${NFPM_VERSION}_Linux_arm64.tar.gz`,
    sha256: "c8fbda66464c76d0dff238ac6edbca5d818c14b333a10611f7dd9a492b7cefde"
  },
  "win32-x64": {
    name: `nfpm_${NFPM_VERSION}_Windows_x86_64.zip`,
    sha256: "bff0281ea31e9606b203809750309073b7a721bac09e6d866b9b917125c73aa0"
  }
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, "node_modules", ".cache", "skylab-linux");
const { version } = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf-8")
);
const output = path.join(root, "release", version);
const packaging = path.join(root, "packaging", "linux");

/** Windows 內建的 tar（bsdtar）也能解 zip；Git Bash 的 GNU tar 不行，所以指定路徑 */
const tar =
  process.platform === "win32"
    ? path.join(process.env.SystemRoot, "System32", "tar.exe")
    : "tar";

const download = async (url, name, sha256) => {
  const file = path.join(cache, name);
  const digest = () =>
    createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (fs.existsSync(file) && digest() === sha256) return file;
  for (let attempt = 1; ; attempt++) {
    console.log(`Downloading ${url}`);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
      break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  if (digest() !== sha256) {
    fs.rmSync(file);
    throw new Error(`${name}: SHA-256 mismatch`);
  }
  return file;
};

const prepareNfpm = async () => {
  const archive = NFPM_ARCHIVES[`${process.platform}-${process.arch}`];
  if (!archive) {
    throw new Error("Linux packages can only be built on Linux or Windows x64");
  }
  const file = await download(
    `https://github.com/goreleaser/nfpm/releases/download/v${NFPM_VERSION}/${archive.name}`,
    archive.name,
    archive.sha256
  );
  const binary = process.platform === "win32" ? "nfpm.exe" : "nfpm";
  execFileSync(tar, ["-xf", path.basename(file), binary], { cwd: cache });
  return path.join(cache, binary);
};

const architectures = process.argv.slice(2);
if (!architectures.length) architectures.push(...Object.keys(NODE_ARCHIVES));
for (const arch of architectures) {
  if (!Object.hasOwn(NODE_ARCHIVES, arch)) {
    throw new Error(`Unsupported architecture: ${arch}`);
  }
}

fs.mkdirSync(cache, { recursive: true });
fs.mkdirSync(output, { recursive: true });
const nfpm = await prepareNfpm();
const stage = path.join(cache, "stage");
fs.rmSync(stage, { recursive: true, force: true });
await bundleLinux(stage);
for (const name of fs.readdirSync(packaging)) {
  fs.copyFileSync(path.join(packaging, name), path.join(stage, name));
}
const doc = path.join(stage, "doc");
fs.mkdirSync(doc);
for (const name of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.txt"]) {
  fs.copyFileSync(path.join(root, name), path.join(doc, name));
}

for (const arch of architectures) {
  const { name, sha256 } = NODE_ARCHIVES[arch];
  const archive = await download(
    `https://nodejs.org/dist/v${NODE_VERSION}/${name}.tar.gz`,
    `${name}.tar.gz`,
    sha256
  );
  execFileSync(
    tar,
    ["-xf", path.basename(archive), `${name}/bin/node`, `${name}/LICENSE`],
    { cwd: cache }
  );
  fs.copyFileSync(
    path.join(cache, name, "bin", "node"),
    path.join(stage, "node")
  );
  fs.copyFileSync(
    path.join(cache, name, "LICENSE"),
    path.join(doc, "LICENSE.node")
  );
  for (const packager of ["deb", "rpm"]) {
    const target = path.join(
      output,
      `SkyLab-Connect-linux-${arch}.${packager}`
    );
    execFileSync(
      nfpm,
      ["package", "-f", "nfpm.yaml", "-p", packager, "-t", target],
      {
        cwd: stage,
        stdio: "inherit",
        env: { ...process.env, ARCH: arch, VERSION: version }
      }
    );
  }
}
fs.copyFileSync(
  path.join(packaging, "install.sh"),
  path.join(output, "install.sh")
);
console.log(`Linux packages are in ${output}`);
