// Frontend build gate for Tauri release builds.
//
// Tauri's `generate_context!` embeds `dist/` via `include_bytes!`, so even a
// byte-identical Vite output (new mtimes) makes Cargo recompile the app crate
// and relink. This gate skips `npm run build` when the frontend inputs have
// not changed, making no-change builds true no-ops.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

function detectRoot() {
  try {
    return resolve(fileURLToPath(new URL("..", import.meta.url)));
  } catch {
    // Test runners may expose a non-file import.meta.url.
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
const CACHE_DIR = join(ROOT, "node_modules", ".cache", "mdreader");
const CACHE_FILE = join(CACHE_DIR, "frontend-build.json");
const LOCK_FILE = join(CACHE_DIR, "build.lock");
const DIST_INDEX = join(ROOT, "dist", "index.html");
const INPUTS = [
  "index.html",
  "src",
  "vite.config.ts",
  "tsconfig.json",
  "package.json",
  "package-lock.json",
];
const LOCK_STALE_MS = 10 * 60 * 1000;
const SCHEMA_VERSION = 1;

function toPosix(path) {
  return path.split(sep).join("/");
}

function collectFiles(root, directory, files) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      collectFiles(root, absolute, files);
    } else if (entry.isFile()) {
      files.push(toPosix(relative(root, absolute)));
    }
  }
}

/** Frontend input files, sorted for a stable hash. */
export function listFrontendInputs(root = ROOT) {
  const files = [];
  for (const input of INPUTS) {
    const absolute = join(root, input);
    if (!existsSync(absolute)) continue;
    const stats = statSync(absolute);
    if (stats.isDirectory()) {
      collectFiles(root, absolute, files);
    } else if (stats.isFile()) {
      files.push(toPosix(relative(root, absolute)));
    }
  }
  return files.sort();
}

/** SHA-256 over sorted paths and file contents. */
export function computeFrontendHash(root = ROOT) {
  const hash = createHash("sha256");
  for (const file of listFrontendInputs(root)) {
    hash.update(file);
    hash.update("\0");
    hash.update(readFileSync(join(root, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function sha256File(path) {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return null;
  }
}

/** Parsed cache manifest, or null when missing/corrupt/unsupported. */
export function readManifest(cacheFile = CACHE_FILE) {
  try {
    const parsed = JSON.parse(readFileSync(cacheFile, "utf8"));
    if (
      !parsed ||
      parsed.schemaVersion !== SCHEMA_VERSION ||
      typeof parsed.inputHash !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Decide whether the frontend build can be skipped.
 * Returns { skip, reason, hash }.
 */
export function shouldSkipFrontendBuild({
  root = ROOT,
  cacheFile = CACHE_FILE,
  distIndex = join(root, "dist", "index.html"),
  force = false,
} = {}) {
  if (force) return { skip: false, reason: "force", hash: null };
  if (!existsSync(distIndex))
    return { skip: false, reason: "dist-missing", hash: null };
  const manifest = readManifest(cacheFile);
  if (!manifest) return { skip: false, reason: "cache-missing", hash: null };
  const hash = computeFrontendHash(root);
  if (manifest.inputHash !== hash) {
    return { skip: false, reason: "hash-changed", hash };
  }
  return { skip: true, reason: "up-to-date", hash };
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

/**
 * Create the frontend build lock atomically. Throws an Error with
 * code "BUILD_LOCKED" when another live build holds it.
 */
export function acquireBuildLock(lockFile = LOCK_FILE, now = Date.now()) {
  mkdirSync(dirname(lockFile), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(lockFile, "wx");
      writeSync(
        fd,
        JSON.stringify({ pid: process.pid, startedAt: new Date(now).toISOString() }),
      );
      closeSync(fd);
      return { path: lockFile };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      let stale = true;
      try {
        const current = JSON.parse(readFileSync(lockFile, "utf8"));
        const startedAt = Date.parse(current.startedAt);
        stale =
          !processAlive(current.pid) ||
          !Number.isFinite(startedAt) ||
          now - startedAt > LOCK_STALE_MS;
      } catch {
        stale = true;
      }
      if (!stale) {
        const locked = new Error("另一个构建正在进行（build.lock 被占用）");
        locked.code = "BUILD_LOCKED";
        throw locked;
      }
      try {
        unlinkSync(lockFile);
      } catch {
        // Another process may have removed it first.
      }
    }
  }
  const error = new Error("无法获取前端构建锁");
  error.code = "BUILD_LOCKED";
  throw error;
}

export function releaseBuildLock(handle) {
  if (!handle?.path) return;
  try {
    unlinkSync(handle.path);
  } catch {
    // Already released.
  }
}

function runFrontendBuild() {
  const result = spawnSync("npm", ["run", "build"], {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    windowsHide: true,
  });
  return result.status ?? 1;
}

/** CLI entry point. Returns the process exit code. */
export function runMain(argv = process.argv.slice(2)) {
  const force = argv.includes("--force");
  let lock;
  try {
    lock = acquireBuildLock();
  } catch (error) {
    if (error?.code === "BUILD_LOCKED") {
      console.error(`[build] ${error.message}`);
      return 1;
    }
    console.warn(`[build] 构建锁不可用：${error.message}；继续构建但不加锁`);
  }

  try {
    const decision = shouldSkipFrontendBuild({ force });
    if (decision.skip) {
      console.log("[build] 前端产物未变化，跳过构建");
      return 0;
    }

    console.log(`[build] 构建前端（原因: ${decision.reason}）`);
    const code = runFrontendBuild();
    if (code !== 0) {
      try {
        unlinkSync(CACHE_FILE);
      } catch {
        // No stale cache to remove.
      }
      return code;
    }

    const manifest = {
      schemaVersion: SCHEMA_VERSION,
      inputHash: computeFrontendHash(),
      builtAt: new Date().toISOString(),
      distIndexHash: sha256File(DIST_INDEX),
    };
    try {
      mkdirSync(dirname(CACHE_FILE), { recursive: true });
      writeFileSync(CACHE_FILE, JSON.stringify(manifest, null, 2));
    } catch (error) {
      console.warn(`[build] 无法写入前端构建缓存：${error.message}`);
    }
    console.log("[build] 前端构建完成");
    return 0;
  } finally {
    releaseBuildLock(lock);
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
