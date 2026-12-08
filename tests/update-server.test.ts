import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { IncomingHttpHeaders, Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  contentTypeFor,
  parseArgs,
  resolveRequestPath,
  runMain,
  startUpdateServer,
} from "../scripts/update-server.mjs";

const ARTIFACT = Buffer.from([0x4d, 0x5a, 0x00, 0x01, 0x02]);

interface ResponseRecord {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "osmr-updater-test-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const channelDir = join(root, "updates", "dev");
  mkdirSync(join(channelDir, "artifacts"), { recursive: true });
  writeFileSync(join(channelDir, "latest.json"), JSON.stringify({ version: "0.1.1" }));
  writeFileSync(
    join(channelDir, "artifacts", "OpenSpecMarkdownReader_0.1.1_x64-setup.exe"),
    ARTIFACT,
  );
  return root;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

async function serve(root: string): Promise<number> {
  const { server } = await startUpdateServer({
    rootDir: root,
    host: "127.0.0.1",
    port: 0,
    log: () => {},
  });
  cleanups.push(() => closeServer(server));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("服务器未监听 TCP 端口");
  }
  return address.port;
}

function send(port: number, path: string, method = "GET"): Promise<ResponseRecord> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

describe("update server", () => {
  it("serves the manifest uncached", async () => {
    const port = await serve(fixtureRoot());

    const response = await send(port, "/updates/dev/latest.json");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(response.body.toString("utf8")).version).toBe("0.1.1");
  });

  it("serves artifact bytes and answers HEAD without a body", async () => {
    const port = await serve(fixtureRoot());
    const path = "/updates/dev/artifacts/OpenSpecMarkdownReader_0.1.1_x64-setup.exe";

    const response = await send(port, path);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("application/octet-stream");
    expect(Buffer.compare(response.body, ARTIFACT)).toBe(0);

    const head = await send(port, path, "HEAD");
    expect(head.status).toBe(200);
    expect(head.headers["content-length"]).toBe(String(ARTIFACT.length));
    expect(head.body.length).toBe(0);
  });

  it("returns 404 for missing files and bare directories", async () => {
    const port = await serve(fixtureRoot());

    expect((await send(port, "/updates/dev/missing.json")).status).toBe(404);
    expect((await send(port, "/updates/dev/")).status).toBe(404);
    expect((await send(port, "/")).status).toBe(404);
  });

  it("refuses paths that escape the update root", async () => {
    const port = await serve(fixtureRoot());

    expect((await send(port, "/updates/%2e%2e/%2e%2e/package.json")).status).toBe(404);
    expect((await send(port, "/updates/dev/latest.json%00.png")).status).toBe(400);
    expect(resolveRequestPath(fixtureRoot(), "/%2e%2e%5cpackage.json").status).toBe(
      404,
    );
  });

  it("rejects methods other than GET and HEAD", async () => {
    const port = await serve(fixtureRoot());

    const response = await send(port, "/updates/dev/latest.json", "POST");

    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe("GET, HEAD");
  });
});

describe("update server arguments", () => {
  it("parses dir, port and host", () => {
    expect(
      parseArgs(["--dir", "updates", "--port", "9000", "--host", "127.0.0.1"]),
    ).toEqual({ dir: "updates", port: 9000, host: "127.0.0.1" });
    expect(parseArgs(["--help"])).toEqual({ help: true });
  });

  it("rejects invalid input", () => {
    expect(() => parseArgs(["--port", "0"])).toThrow("端口不合法");
    expect(() => parseArgs(["--port", "abc"])).toThrow("端口不合法");
    expect(() => parseArgs(["--unknown", "x"])).toThrow("未知参数");
    expect(() => parseArgs(["--dir"])).toThrow("缺少值");
    expect(() => parseArgs(["updates"])).toThrow("无法识别");
  });

  it("prints usage for --help without starting a server", async () => {
    const lines: string[] = [];

    const code = await runMain(["--help"], {}, (line) => lines.push(line));

    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("scripts/update-server.mjs");
  });

  it("maps artifact extensions to stable content types", () => {
    expect(contentTypeFor("/x/latest.json")).toBe("application/json; charset=utf-8");
    expect(contentTypeFor("/x/setup.exe")).toBe("application/octet-stream");
    expect(contentTypeFor("/x/setup.exe.sig")).toBe("text/plain; charset=utf-8");
  });
});
