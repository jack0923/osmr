// Publish a signed updater artifact for one channel.
//
// Generates the Tauri updater static manifest (`latest.json`) from the NSIS
// installer and its `.sig`, checks the project version in its three homes, and
// refuses to publish below the channel's already-published version. Artifacts
// are written first and `latest.json` is replaced atomically last, so clients
// never see a manifest pointing at a missing file.
//
// Usage:
//   node scripts/publish-update.mjs --artifact <setup.exe> [--signature <sig>]
//     [--channel dev] [--base http://10.0.0.5:8730] [--notes "一句话摘要"]
//     [--target windows-x86_64] [--out /srv/osmr-updates | --scp user@host:/srv/osmr-updates]
//
// `--channel` defaults to OSMR_CHANNEL (or stable) and `--base` defaults to
// OSMR_UPDATE_BASE; the base must be the same prefix the app was built with.

import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function detectRoot() {
  try {
    return resolve(fileURLToPath(new URL("..", import.meta.url)));
  } catch {
    return process.cwd();
  }
}

function detectModulePath() {
  try {
    return fileURLToPath(import.meta.url);
  } catch {
    return "";
  }
}

const ROOT = detectRoot();
const TARGET_DEFAULT = "windows-x86_64";
const CHANNELS = new Set(["stable", "dev"]);

/** Split a semver string into its numeric core and prerelease identifiers. */
export function parseVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(
    String(version).trim(),
  );
  if (!match) throw new Error(`版本号不合法：${version}`);
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

/** Semver precedence: <0 left is older, 0 equal, >0 left is newer. */
export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] - b.core[index];
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const x = a.prerelease[index];
    const y = b.prerelease[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xNumeric = /^\d+$/.test(x);
    const yNumeric = /^\d+$/.test(y);
    if (xNumeric && yNumeric) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    } else if (xNumeric !== yNumeric) {
      return xNumeric ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

function cargoPackageVersion(text) {
  let inPackage = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[")) {
      inPackage = trimmed === "[package]";
      continue;
    }
    if (!inPackage) continue;
    const match = /^version\s*=\s*"([^"]+)"/.exec(trimmed);
    if (match) return match[1];
  }
  throw new Error("Cargo.toml 未找到 [package].version");
}

/**
 * Read the version from Cargo.toml / package.json / tauri.conf.json and
 * require all three to agree; publishing a mismatched build is a hard error.
 */
export function readProjectVersion(root = ROOT) {
  const packageVersion = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  ).version;
  const tauriVersion = JSON.parse(
    readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"),
  ).version;
  const cargoVersion = cargoPackageVersion(
    readFileSync(join(root, "src-tauri", "Cargo.toml"), "utf8"),
  );
  const versions = [
    ["package.json", packageVersion],
    ["src-tauri/Cargo.toml", cargoVersion],
    ["src-tauri/tauri.conf.json", tauriVersion],
  ];
  const distinct = new Set(versions.map(([, version]) => version));
  if (distinct.size !== 1) {
    const detail = versions.map(([file, version]) => `${file}=${version}`).join(", ");
    throw new Error(`版本号不一致（${detail}），拒绝发布。`);
  }
  return packageVersion;
}

/** Version at `{outDir}/updates/{channel}/latest.json`, or null. */
export function readPublishedVersion(outDir, channel) {
  const file = join(resolve(outDir), "updates", channel, "latest.json");
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return typeof parsed.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

/** Refuse to publish below the version already announced on the channel. */
export function assertNotDowngrade(version, previous) {
  if (previous && compareVersions(version, previous) < 0) {
    throw new Error(`版本 ${version} 低于同通道已发布版本 ${previous}，拒绝发布。`);
  }
}

/** Build the static updater manifest for one platform. */
export function buildManifest({
  version,
  notes,
  channel,
  base,
  artifactName,
  signature,
  target = TARGET_DEFAULT,
  publishedAt = new Date(),
}) {
  const root = base.replace(/\/+$/, "");
  const manifest = {
    version,
    pub_date: publishedAt.toISOString(),
    platforms: {
      [target]: {
        signature: signature.trim(),
        url: `${root}/updates/${channel}/artifacts/${artifactName}`,
      },
    },
  };
  if (notes && notes.trim().length > 0) manifest.notes = notes.trim();
  return manifest;
}

/** Write the artifact and then the manifest, each via temp file + rename. */
export function publishLocal({ outDir, channel, artifactPath, manifest }) {
  const channelDir = join(resolve(outDir), "updates", channel);
  const artifactsDir = join(channelDir, "artifacts");
  mkdirSync(artifactsDir, { recursive: true });

  const artifactName = basename(artifactPath);
  const destination = join(artifactsDir, artifactName);
  const artifactTemp = `${destination}.tmp`;
  copyFileSync(artifactPath, artifactTemp);
  renameSync(artifactTemp, destination);

  const latestPath = join(channelDir, "latest.json");
  const latestTemp = `${latestPath}.tmp`;
  writeFileSync(latestTemp, `${JSON.stringify(manifest, null, 2)}\n`);
  renameSync(latestTemp, latestPath);

  return { artifact: destination, latest: latestPath };
}

function splitScpTarget(target) {
  const index = target.lastIndexOf(":");
  if (index <= 0 || index === target.length - 1) {
    throw new Error("--scp 需要形如 user@host:/srv/osmr-updates 的目标");
  }
  return {
    host: target.slice(0, index),
    dir: target.slice(index + 1).replace(/\/+$/, ""),
  };
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) {
    throw new Error(`无法执行 ${command}：${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${command} 失败（退出码 ${result.status}）`);
  }
}

/** Read the remote channel version; a missing file is null, ssh failure throws. */
export function readRemotePublishedVersion(scpTarget, channel) {
  const { host, dir } = splitScpTarget(scpTarget);
  const file = `${dir}/updates/${channel}/latest.json`;
  const result = spawnSync("ssh", [host, `cat ${shellQuote(file)}`], {
    encoding: "utf8",
  });
  if (result.error) {
    throw new Error(`无法执行 ssh：${result.error.message}`);
  }
  if (result.status === 255) {
    throw new Error(`无法连接 ${host}，未发布任何文件。`);
  }
  if (result.status !== 0) return null;
  try {
    const parsed = JSON.parse(result.stdout);
    return typeof parsed.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

export function publishRemote({ scpTarget, channel, artifactPath, manifest }) {
  const { host, dir } = splitScpTarget(scpTarget);
  const remoteChannel = `${dir}/updates/${channel}`;
  const artifactName = basename(artifactPath);

  run("ssh", [host, `mkdir -p ${shellQuote(`${remoteChannel}/artifacts`)}`]);
  // 产物先:即便传输中断,旧 latest.json 仍指向完整可用的旧版本。
  run("scp", [artifactPath, `${host}:${remoteChannel}/artifacts/${artifactName}`]);

  // JSON 最后:先传临时文件,再在远端原子替换。
  const tempDir = mkdtempSync(join(tmpdir(), "osmr-publish-"));
  try {
    const localTemp = join(tempDir, "latest.json");
    writeFileSync(localTemp, `${JSON.stringify(manifest, null, 2)}\n`);
    const remoteTemp = `${remoteChannel}/latest.json.tmp`;
    run("scp", [localTemp, `${host}:${remoteTemp}`]);
    run("ssh", [
      host,
      `mv -f ${shellQuote(remoteTemp)} ${shellQuote(`${remoteChannel}/latest.json`)}`,
    ]);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  return { host, channelDir: remoteChannel };
}

export function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      throw new Error(`无法识别的参数：${token}`);
    }
    const key = token.slice(2);
    if (key === "help") {
      args.help = true;
      continue;
    }
    if (!KNOWN_ARGS.has(key)) {
      throw new Error(`未知参数：--${key}`);
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`参数 --${key} 缺少值`);
    }
    args[key] = value;
    index += 1;
  }
  return args;
}

const KNOWN_ARGS = new Set([
  "artifact",
  "signature",
  "channel",
  "base",
  "out",
  "scp",
  "notes",
  "target",
]);

function printUsage() {
  console.log(`发布签名更新包:
  node scripts/publish-update.mjs --artifact <setup.exe> [--signature <sig>]
    [--channel stable|dev] [--base <端点前缀>] [--notes <说明>]
    [--target windows-x86_64] [--out <本地目录> | --scp <user@host:/目录>]`);
}

/** CLI entry point. Returns the process exit code. */
export function runMain(argv = process.argv.slice(2), env = process.env) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      printUsage();
      return 0;
    }

    const artifact = args.artifact;
    if (!artifact) throw new Error("缺少 --artifact <setup.exe>");
    const artifactPath = resolve(artifact);
    if (!existsSync(artifactPath)) {
      throw new Error(`安装包不存在：${artifactPath}`);
    }
    const signaturePath = resolve(args.signature ?? `${artifactPath}.sig`);
    if (!existsSync(signaturePath)) {
      throw new Error(
        `缺少签名文件：${signaturePath}（请确认 createUpdaterArtifacts 已开启且构建时提供了签名私钥）`,
      );
    }

    const channel = args.channel ?? env.OSMR_CHANNEL ?? "stable";
    if (!CHANNELS.has(channel)) {
      throw new Error(`通道不合法：${channel}（只支持 stable / dev）`);
    }
    const base = args.base ?? env.OSMR_UPDATE_BASE;
    if (!base) {
      throw new Error("缺少 --base 或环境变量 OSMR_UPDATE_BASE");
    }
    if (!args.out && !args.scp) {
      throw new Error("需要 --out <本地目录> 或 --scp <user@host:/目录>");
    }
    if (args.out && args.scp) {
      throw new Error("--out 与 --scp 只能选择一个");
    }

    const version = readProjectVersion();
    const previous = args.out
      ? readPublishedVersion(args.out, channel)
      : readRemotePublishedVersion(args.scp, channel);
    assertNotDowngrade(version, previous);

    const manifest = buildManifest({
      version,
      notes: args.notes,
      channel,
      base,
      artifactName: basename(artifactPath),
      signature: readFileSync(signaturePath, "utf8"),
      target: args.target ?? TARGET_DEFAULT,
    });

    if (args.out) {
      const result = publishLocal({
        outDir: args.out,
        channel,
        artifactPath,
        manifest,
      });
      console.log(`[publish] ${channel} ${version} -> ${result.latest}`);
      console.log(`[publish] 产物：${result.artifact}`);
    } else {
      const result = publishRemote({
        scpTarget: args.scp,
        channel,
        artifactPath,
        manifest,
      });
      console.log(
        `[publish] ${channel} ${version} -> ${result.host}:${result.channelDir}/latest.json`,
      );
    }
    return 0;
  } catch (error) {
    console.error(`[publish] ${error.message}`);
    return 1;
  }
}

const modulePath = detectModulePath();
const invoked =
  modulePath.length > 0 &&
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === modulePath.toLowerCase();
if (invoked) {
  process.exit(runMain());
}
