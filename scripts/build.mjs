// Cross-platform release build entry (replaces the old PowerShell build.ps1).
//
//   npm run build:app        -> Windows release exe only (no installer)
//   npm run build:installer  -> Windows release exe + NSIS installer
//
// On Windows it builds natively; on Linux/macOS it cross-compiles the Windows
// target with cargo-xwin, the same path used for the published dev builds.
//
// Exit codes: 0 success, 1 build failure, 2 preflight failure.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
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
export const WINDOWS_TARGET = "x86_64-pc-windows-msvc";

/** Cross-compile everywhere except native Windows. */
export function isCrossCompile(platform) {
  return platform !== "win32";
}

/** Release directory for the chosen platform (host or cross target). */
export function releaseDir(platform) {
  return isCrossCompile(platform)
    ? join(ROOT, "src-tauri", "target", WINDOWS_TARGET, "release")
    : join(ROOT, "src-tauri", "target", "release");
}

/** Validate and normalize the update channel. Throws on invalid input. */
export function resolveChannel(rawChannel) {
  const channel = (rawChannel ?? "").trim() || "stable";
  if (channel !== "stable" && channel !== "dev") {
    throw new Error(`OSMR_CHANNEL 不合法：${channel}（只支持 stable / dev）`);
  }
  return channel;
}

/** Validate the update base prefix when provided. */
export function validateBase(base) {
  const value = (base ?? "").trim();
  if (value && !/^https?:\/\//.test(value)) {
    throw new Error(`OSMR_UPDATE_BASE 不合法：${value}（需以 http:// 或 https:// 开头）`);
  }
  return value;
}

/** Build args for `npm run tauri -- build`. */
export function buildArgs(target, platform) {
  const args = ["run", "tauri", "--", "build"];
  if (isCrossCompile(platform)) {
    args.push("--runner", "cargo-xwin", "--target", WINDOWS_TARGET);
  }
  if (target === "app") args.push("--no-bundle");
  return args;
}

/** Environment overrides for the build subprocess. */
export function buildEnv(env, platform) {
  const overrides = { OSMR_CHANNEL: resolveChannel(env.OSMR_CHANNEL) };
  const base = validateBase(env.OSMR_UPDATE_BASE);
  if (base) overrides.OSMR_UPDATE_BASE = base;
  if (isCrossCompile(platform)) {
    overrides.CI = "true";
    overrides.XWIN_ARCH = "x86_64";
  }
  return overrides;
}

/** Find the built exe and, for installer builds, the NSIS installer + .sig. */
export function findArtifacts(target, platform) {
  const dir = releaseDir(platform);
  const exe = join(dir, "osmr.exe");
  const artifacts = { exe: existsSync(exe) ? exe : null, installer: null, signature: null };
  if (target !== "installer") return artifacts;

  const nsisDir = join(dir, "bundle", "nsis");
  if (!existsSync(nsisDir)) return artifacts;
  const installers = readdirSync(nsisDir)
    .filter((name) => name.toLowerCase().endsWith(".exe"))
    .map((name) => join(nsisDir, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (installers.length > 0) {
    artifacts.installer = installers[0];
    const sig = `${installers[0]}.sig`;
    if (existsSync(sig)) artifacts.signature = sig;
  }
  return artifacts;
}

function sizeMb(path) {
  return path ? (statSync(path).size / 1024 / 1024).toFixed(2) : null;
}

function parseArgs(argv) {
  let target = "app";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--target" && argv[i + 1]) {
      target = argv[++i];
    } else if (argv[i].startsWith("--target=")) {
      target = argv[i].slice("--target=".length);
    }
  }
  return target;
}

function runMain() {
  const target = parseArgs(process.argv.slice(2));
  if (target !== "app" && target !== "installer") {
    console.error(`[build] --target 只能是 app 或 installer，收到：${target}`);
    return 2;
  }

  let channel;
  let base;
  try {
    channel = resolveChannel(process.env.OSMR_CHANNEL);
    base = validateBase(process.env.OSMR_UPDATE_BASE);
  } catch (error) {
    console.error(`[build] ${error.message}`);
    return 2;
  }
  if (target === "installer" && !process.env.TAURI_SIGNING_PRIVATE_KEY) {
    console.error("[build] 缺少 TAURI_SIGNING_PRIVATE_KEY：安装包必须签名，客户端才能验证更新。");
    return 2;
  }

  const platform = process.platform;
  console.log(`[build] 目标：${target}；通道：${channel}${channel === "dev" ? "（开发版）" : ""}`);
  console.log(`[build] 更新端点：${base || "未设置（客户端将静默禁用更新）"}`);
  console.log(
    `[build] 方式：${isCrossCompile(platform) ? `cargo-xwin 交叉编译 ${WINDOWS_TARGET}` : "Windows 原生构建"}`,
  );

  const args = buildArgs(target, platform);
  const env = { ...process.env, ...buildEnv(process.env, platform) };
  const started = Date.now();
  const result = spawnSync("npm", args, { cwd: ROOT, env, stdio: "inherit", shell: platform === "win32" });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);

  if (result.error) {
    console.error(`[build] 无法启动构建：${result.error.message}`);
    return 1;
  }
  if (result.status !== 0) {
    console.error(`[build] 构建失败（退出码 ${result.status}，耗时 ${elapsed} 秒）。`);
    return 1;
  }

  const artifacts = findArtifacts(target, platform);
  if (!artifacts.exe) {
    console.error(`[build] 构建报告成功，但未找到产物：${artifacts.exe}`);
    return 1;
  }
  console.log(`[build] 构建成功（耗时 ${elapsed} 秒）。`);
  console.log(`[build] exe：${artifacts.exe}（${sizeMb(artifacts.exe)} MB）`);
  if (target === "installer") {
    if (!artifacts.installer) {
      console.error("[build] 未找到 NSIS 安装包。");
      return 1;
    }
    console.log(`[build] 安装包：${artifacts.installer}（${sizeMb(artifacts.installer)} MB）`);
    if (!artifacts.signature) {
      console.error("[build] 未找到更新签名（.sig）：请确认 createUpdaterArtifacts 与签名私钥。");
      return 1;
    }
    console.log(`[build] 更新签名：${artifacts.signature}`);
    console.log(`[build] 发布：node scripts/publish-update.mjs --artifact "${artifacts.installer}" --channel ${channel} --base <更新端点前缀> --out <目标目录>`);
  }
  return 0;
}

const modulePath = detectModulePath();
const invoked =
  modulePath.length > 0 &&
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === modulePath.toLowerCase();
if (invoked) {
  process.exit(runMain());
}
