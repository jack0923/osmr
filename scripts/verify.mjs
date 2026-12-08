// Cross-platform local quality gate (Linux + Windows).
//
// Modes mirror the former PowerShell gate:
//   full     发布门禁:无条件全量验证(前端 + Vite 生产构建 + Rust + release 性能测试)
//   quick    提交门禁:按未提交 diff(含未跟踪文件)选择切片,只跑相关检查;
//            命中扫描/渲染热路径时自动追加 release 性能测试;
//            可追加 --with-perf 强制运行性能测试
//   frontend | rust | perf  单独运行一个切片
//
// Usage:
//   node scripts/verify.mjs [--mode full|quick|frontend|rust|perf] [--with-perf]
//   npm run verify / verify:quick / verify:frontend / verify:rust / verify:perf
//
// `-WithPerf` 作为旧习惯的别名继续可用。任一步失败以非零退出码结束。

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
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
const MODES = new Set(["full", "quick", "frontend", "rust", "perf"]);

// ---- 域模式(git 输出为 '/' 分隔路径)----
const FRONTEND_PATTERNS = [
  "src/**",
  "tests/**",
  "index.html",
  "tsconfig*.json",
  "vite.config.*",
  "vitest.config.*",
  "eslint.config.*",
  "package.json",
  "package-lock.json",
  ".prettierrc*",
  ".prettierignore",
];
// 命中这些时,前端切片追加 Vite 生产构建(配置与入口文件只有构建才能覆盖)。
const BUILD_CONFIG_PATTERNS = ["vite.config.*", "index.html"];
const RUST_PATTERNS = [
  "src-tauri/src/**",
  "src-tauri/tests/**",
  "src-tauri/build.rs",
  "src-tauri/Cargo.toml",
  "src-tauri/Cargo.lock",
  "rustfmt.toml",
];
// SC-001 / SC-002 热路径:quick 模式命中即自动跑 release 性能测试。
// 若新增/重命名热路径模块,请同步维护此列表。
const HOT_PATH_PATTERNS = [
  "src-tauri/src/scan.rs",
  "src-tauri/src/markdown.rs",
  "src-tauri/tests/perf_scan.rs",
  "src-tauri/tests/perf_render.rs",
];

const patternCache = new Map();

/** PowerShell -like 风格的匹配:支持 * 与 ?,大小写不敏感。 */
export function matchPattern(file, pattern) {
  let regexp = patternCache.get(pattern);
  if (!regexp) {
    let source = "";
    for (const char of pattern) {
      if (char === "*") source += ".*";
      else if (char === "?") source += ".";
      else source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    regexp = new RegExp(`^${source}$`, "i");
    patternCache.set(pattern, regexp);
  }
  return regexp.test(file);
}

function matchesAny(file, patterns) {
  return patterns.some((pattern) => matchPattern(file, pattern));
}

/** 纯决策:给定变更文件,选出本次 quick 门禁要跑的切片。 */
export function selectSlices(changedFiles, { withPerf = false } = {}) {
  const runFrontend = changedFiles.some((file) => matchesAny(file, FRONTEND_PATTERNS));
  const runBuild = changedFiles.some((file) => matchesAny(file, BUILD_CONFIG_PATTERNS));
  const rustChanged = changedFiles.filter((file) => matchesAny(file, RUST_PATTERNS));
  const runRust = rustChanged.length > 0;

  let runPerf = false;
  let perfReason = "跳过";
  let withPerfSkipped = false;
  if (withPerf) {
    if (runRust) {
      runPerf = true;
      perfReason = "--with-perf 指定";
    } else {
      withPerfSkipped = true;
    }
  } else if (
    runRust &&
    rustChanged.some((file) => matchesAny(file, HOT_PATH_PATTERNS))
  ) {
    runPerf = true;
    perfReason = "命中扫描/渲染热路径(自动)";
  }

  const uncovered = changedFiles.filter(
    (file) =>
      !matchesAny(file, FRONTEND_PATTERNS) &&
      !matchesAny(file, RUST_PATTERNS) &&
      !matchesAny(file, BUILD_CONFIG_PATTERNS),
  );

  return {
    runFrontend,
    runBuild,
    runRust,
    runPerf,
    perfReason,
    withPerfSkipped,
    uncovered,
  };
}

export function parseArgs(argv) {
  let mode = "full";
  let withPerf = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const lower = token.toLowerCase();

    if (lower === "--help" || lower === "-h") {
      return { help: true };
    }
    if (lower === "--with-perf" || lower === "-withperf") {
      withPerf = true;
      continue;
    }
    if (lower === "--mode" || lower === "-mode") {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("-")) {
        throw new Error("参数 --mode 缺少值");
      }
      mode = value;
      index += 1;
      continue;
    }
    if (lower.startsWith("--mode=") || lower.startsWith("-mode=")) {
      mode = token.slice(token.indexOf("=") + 1);
      continue;
    }
    throw new Error(`未知参数：${token}`);
  }

  if (!MODES.has(mode)) {
    throw new Error(`模式不合法：${mode}（只支持 ${[...MODES].join(" / ")}）`);
  }
  return { mode, withPerf };
}

function npmInvocation(args) {
  return process.platform === "win32"
    ? { command: "npm.cmd", args, shell: true }
    : { command: "npm", args, shell: false };
}

function cargoInvocation(args) {
  return { command: "cargo", args, shell: false };
}

function step(name, invocation) {
  return { name, ...invocation };
}

const FRONTEND_STEPS = [
  step("npm run typecheck", npmInvocation(["run", "typecheck"])),
  step("npm test", npmInvocation(["test"])),
  step("npm run lint", npmInvocation(["run", "lint"])),
];
const BUILD_STEPS = [step("npm run build", npmInvocation(["run", "build"]))];
const RUST_STEPS = [
  step(
    "cargo fmt --check",
    cargoInvocation([
      "fmt",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--",
      "--check",
    ]),
  ),
  step(
    "cargo clippy",
    cargoInvocation([
      "clippy",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--all-targets",
      "--",
      "-D",
      "warnings",
    ]),
  ),
  step(
    "cargo test",
    cargoInvocation(["test", "--manifest-path", "src-tauri/Cargo.toml"]),
  ),
];
// SC-001 / SC-002 预算按发布构建度量;perf_watch 覆盖监听空闲/突发预算。
const PERF_STEPS = [
  step(
    "cargo test (release perf)",
    cargoInvocation([
      "test",
      "--release",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--test",
      "perf_render",
      "--test",
      "perf_scan",
      "--test",
      "perf_watch",
    ]),
  ),
];

function runStep(stepDef, log) {
  log("");
  log(`=== ${stepDef.name} ===`);
  const result = spawnSync(stepDef.command, stepDef.args, {
    stdio: "inherit",
    shell: stepDef.shell,
  });
  if (result.error) {
    throw new Error(`无法执行 ${stepDef.command}：${result.error.message}`);
  }
  if (result.status !== 0) {
    const exit = result.status ?? result.signal ?? "unknown";
    log(`FAILED: ${stepDef.name} (exit ${exit})`);
    throw new Error(`Gate step failed: ${stepDef.name}`);
  }
}

function runSlice(label, steps, log) {
  if (steps.length === 0) return;
  log("");
  log(`--- ${label} ---`);
  for (const stepDef of steps) {
    runStep(stepDef, log);
  }
}

function gitLines(args) {
  const result = spawnSync("git", ["-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** 收集相对 HEAD 的未提交改动(含未跟踪文件);git 不可用时返回 null。 */
export function collectChangedFiles() {
  const diffed = gitLines(["diff", "HEAD", "--name-only"]);
  const untracked = gitLines(["ls-files", "--others", "--exclude-standard"]);
  if (diffed === null || untracked === null) return null;
  return [...new Set([...diffed, ...untracked])].sort((left, right) =>
    left.toLowerCase().localeCompare(right.toLowerCase()),
  );
}

function runGate({ mode, withPerf }, log) {
  if (mode === "full") {
    log("Gate mode: full (发布门禁, 无条件全量)");
    runSlice("frontend", FRONTEND_STEPS, log);
    runSlice("vite production build", BUILD_STEPS, log);
    runSlice("rust", RUST_STEPS, log);
    runSlice("release perf (SC-001/SC-002)", PERF_STEPS, log);
    return;
  }
  if (mode === "frontend") {
    log("Gate mode: frontend (单切片)");
    runSlice("frontend", FRONTEND_STEPS, log);
    return;
  }
  if (mode === "rust") {
    log("Gate mode: rust (单切片)");
    runSlice("rust", RUST_STEPS, log);
    return;
  }
  if (mode === "perf") {
    log("Gate mode: perf (单切片)");
    runSlice("release perf (SC-001/SC-002)", PERF_STEPS, log);
    return;
  }

  // quick
  log("Gate mode: quick (提交门禁, diff 感知)");
  const changed = collectChangedFiles();
  if (changed === null) {
    log("[verify:quick] git 不可用或当前目录不是仓库：退化为前端+Rust 双切片。");
    runSlice("frontend", FRONTEND_STEPS, log);
    runSlice("rust", RUST_STEPS, log);
    return;
  }
  if (changed.length === 0) {
    log("[verify:quick] 工作区相对 HEAD 无改动，无需验证。");
    return;
  }

  const selection = selectSlices(changed, { withPerf });
  if (selection.withPerfSkipped) {
    log("[verify:quick] --with-perf 但本次改动不含 Rust 代码，跳过性能测试。");
  }

  log("");
  log(`[verify:quick] 变更文件: ${changed.length} 个`);
  log(
    `[verify:quick] 前端切片: ${selection.runFrontend} | Vite 构建: ${selection.runBuild} | Rust 切片: ${selection.runRust} | release perf: ${selection.runPerf}(${selection.perfReason})`,
  );
  if (selection.uncovered.length > 0) {
    log("[verify:quick] 以下文件不受 quick 门禁覆盖(由发布门禁/构建流程兜底):");
    for (const file of selection.uncovered) {
      log(`  - ${file}`);
    }
  }

  if (!selection.runFrontend && !selection.runRust && !selection.runBuild) {
    log("[verify:quick] 本次改动不涉及代码检查域，跳过全部检查。");
    return;
  }

  if (selection.runFrontend) runSlice("frontend", FRONTEND_STEPS, log);
  if (selection.runBuild) runSlice("vite production build", BUILD_STEPS, log);
  if (selection.runRust) runSlice("rust", RUST_STEPS, log);
  if (selection.runPerf) {
    runSlice("release perf (SC-001/SC-002)", PERF_STEPS, log);
  }
}

function printUsage(log) {
  log(`本地质量门禁(跨平台):
  node scripts/verify.mjs [--mode full|quick|frontend|rust|perf] [--with-perf]

  --mode       默认 full(发布门禁);quick 按未提交 diff 选择切片
  --with-perf  quick 模式强制运行 release 性能测试(-WithPerf 亦可)
  --help       显示本说明`);
}

export function runMain(
  argv = process.argv.slice(2),
  { log = console.log, errorLog = console.error } = {},
) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    errorLog(`[verify] ${error.message}`);
    return 1;
  }
  if (options.help) {
    printUsage(log);
    return 0;
  }

  try {
    process.chdir(ROOT);
  } catch (error) {
    errorLog(`[verify] 无法进入仓库根目录 ${ROOT}：${error.message}`);
    return 1;
  }

  try {
    runGate(options, log);
    log("");
    log("All gate checks passed.");
    return 0;
  } catch (error) {
    errorLog(`[verify] ${error.message}`);
    return 1;
  }
}

const modulePath = detectModulePath();
const invoked =
  modulePath.length > 0 &&
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === modulePath.toLowerCase();
if (invoked) {
  process.exitCode = runMain();
}
