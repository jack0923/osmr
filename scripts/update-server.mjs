// Serve the static update tree (latest.json + artifacts) for local acceptance.
//
// Zero dependencies: the Tauri updater performs two plain GETs (manifest and
// artifact), which Node's http server handles directly on any platform — the
// Windows machine running acceptance does not need Python. Usage:
//   node scripts/update-server.mjs [--dir <root>] [--port 8730] [--host 0.0.0.0]
//
// Defaults: OSMR_UPDATE_ROOT (else <repo>/.update-server), OSMR_UPDATE_PORT
// (else 8730) and OSMR_UPDATE_HOST (else 0.0.0.0).

import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, join, resolve, sep } from "node:path";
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
const DEFAULT_PORT = 8730;
const CHANNELS = ["dev", "stable"];

const CONTENT_TYPES = {
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".sig": "text/plain; charset=utf-8",
  ".exe": "application/octet-stream",
  ".msi": "application/octet-stream",
};

export function contentTypeFor(filePath) {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

const KNOWN_ARGS = new Set(["dir", "port", "host"]);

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
  if (args.port !== undefined) {
    args.port = parsePort(args.port);
  }
  return args;
}

function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`端口不合法：${value}`);
  }
  return port;
}

/** Map a request URL to a file under rootDir, refusing anything outside it. */
export function resolveRequestPath(rootDir, requestUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(
      new URL(requestUrl ?? "/", "http://localhost").pathname,
    );
  } catch {
    return { status: 400 };
  }
  if (pathname.includes("\0")) {
    return { status: 400 };
  }

  const root = resolve(rootDir);
  // Treat backslashes as separators on every platform so `..\..` cannot slip
  // past the containment check when the server runs on Windows.
  const target = resolve(root, `.${pathname.replace(/\\/g, "/")}`);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (target !== root && !target.startsWith(prefix)) {
    return { status: 404 };
  }

  let filePath = target;
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, "index.html");
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    return { status: 404 };
  }
  return { status: 200, filePath };
}

export function createUpdateServer({ rootDir, log = console.log }) {
  const root = resolve(rootDir);
  return createServer((request, response) => {
    const method = request.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      log(`[updater] ${method} ${request.url} 405`);
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end();
      return;
    }

    const resolved = resolveRequestPath(root, request.url);
    if (resolved.status !== 200) {
      log(`[updater] ${method} ${request.url} ${resolved.status}`);
      response.writeHead(resolved.status, {
        "Content-Type": "text/plain; charset=utf-8",
        // The manifest must never be served from a cache: a stale latest.json
        // hides a freshly published version.
        "Cache-Control": "no-store",
      });
      response.end(resolved.status === 400 ? "bad request\n" : "not found\n");
      return;
    }

    const size = statSync(resolved.filePath).size;
    log(`[updater] ${method} ${request.url} 200 ${size}B`);
    response.writeHead(200, {
      "Content-Type": contentTypeFor(resolved.filePath),
      "Content-Length": size,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (method === "HEAD") {
      response.end();
      return;
    }
    const stream = createReadStream(resolved.filePath);
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  });
}

export async function startUpdateServer({
  rootDir = join(ROOT, ".update-server"),
  host = "0.0.0.0",
  port = DEFAULT_PORT,
  log = console.log,
} = {}) {
  const root = resolve(rootDir);
  mkdirSync(root, { recursive: true });
  const server = createUpdateServer({ rootDir: root, log });
  await new Promise((resolvePromise, rejectPromise) => {
    const onError = (error) => rejectPromise(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      resolvePromise();
    });
  });
  return { server, root, host, port };
}

function lanAddresses() {
  const addresses = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if ((entry.family === "IPv4" || entry.family === 4) && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

function printEndpoints(root, host, port, log) {
  const hosts =
    host === "0.0.0.0" || host === "::" ? ["127.0.0.1", ...lanAddresses()] : [host];
  const channels = CHANNELS.filter((channel) =>
    existsSync(join(root, "updates", channel, "latest.json")),
  );
  if (channels.length === 0) {
    log(`[updater] 尚无已发布通道；发布后会自动出现在此目录：${join(root, "updates")}`);
    return;
  }
  for (const base of hosts) {
    for (const channel of channels) {
      log(
        `[updater] ${channel} 检查端点：http://${base}:${port}/updates/${channel}/latest.json`,
      );
    }
  }
}

function printUsage(log) {
  log(`启动本地静态更新服务:
  node scripts/update-server.mjs [--dir <更新目录>] [--port 8730] [--host 0.0.0.0]

  --dir   更新目录（含 updates/<通道>/latest.json），默认为仓库内 .update-server/
  --port  监听端口，默认 8730
  --host  监听地址，默认 0.0.0.0（局域网内其他机器可访问）
  也可用 OSMR_UPDATE_ROOT / OSMR_UPDATE_PORT / OSMR_UPDATE_HOST 指定。`);
}

export async function runMain(
  argv = process.argv.slice(2),
  env = process.env,
  log = console.log,
  errorLog = console.error,
) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      printUsage(log);
      return 0;
    }

    const rootDir = resolve(
      args.dir ?? env.OSMR_UPDATE_ROOT ?? join(ROOT, ".update-server"),
    );
    const host = args.host ?? env.OSMR_UPDATE_HOST ?? "0.0.0.0";
    const port =
      args.port ??
      (env.OSMR_UPDATE_PORT ? parsePort(env.OSMR_UPDATE_PORT) : DEFAULT_PORT);

    const { server } = await startUpdateServer({ rootDir, host, port, log });
    log(`[updater] 服务目录：${rootDir}`);
    log(`[updater] 已启动：http://${host}:${port}（Ctrl+C 停止）`);
    printEndpoints(rootDir, host, port, log);

    await new Promise((resolvePromise) => {
      const stop = () => {
        server.closeAllConnections?.();
        server.close(() => resolvePromise());
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
    return 0;
  } catch (error) {
    errorLog(`[updater] ${error.message}`);
    return 1;
  }
}

const modulePath = detectModulePath();
const invoked =
  modulePath.length > 0 &&
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]).toLowerCase() === modulePath.toLowerCase();
if (invoked) {
  runMain().then((code) => {
    process.exitCode = code;
  });
}
