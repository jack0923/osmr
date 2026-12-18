import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireBuildLock,
  computeFrontendHash,
  readManifest,
  releaseBuildLock,
  shouldSkipFrontendBuild,
} from "../scripts/build-frontend.mjs";
import {
  WINDOWS_TARGET,
  buildArgs,
  buildEnv,
  isCrossCompile,
  resolveChannel,
  validateBase,
} from "../scripts/build.mjs";

const fixtures: string[] = [];

function makeFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "osmr-build-"));
  fixtures.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "index.html"), '<div id="root"></div>');
  writeFileSync(join(root, "src", "app.ts"), "export const value = 1;\n");
  writeFileSync(join(root, "package.json"), '{"name":"fixture"}');
  return root;
}

function writeManifest(cacheFile: string, inputHash: string): void {
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(
    cacheFile,
    JSON.stringify({
      schemaVersion: 1,
      inputHash,
      builtAt: new Date().toISOString(),
      distIndexHash: "dist-hash",
    }),
  );
}

function makeDist(root: string): string {
  const distIndex = join(root, "dist", "index.html");
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(distIndex, '<div id="root"></div>');
  return distIndex;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    rmSync(fixture, { recursive: true, force: true });
  }
});

describe("frontend build manifest", () => {
  it("hashes sorted input paths and contents", () => {
    const root = makeFixture();
    const first = computeFrontendHash(root);
    expect(computeFrontendHash(root)).toBe(first);

    writeFileSync(join(root, "src", "app.ts"), "export const value = 2;\n");
    expect(computeFrontendHash(root)).not.toBe(first);
  });

  it("returns null for a missing or corrupt manifest", () => {
    const root = makeFixture();
    const cacheFile = join(root, "cache", "frontend-build.json");
    expect(readManifest(cacheFile)).toBeNull();

    mkdirSync(join(root, "cache"), { recursive: true });
    writeFileSync(cacheFile, "{not json");
    expect(readManifest(cacheFile)).toBeNull();

    writeFileSync(cacheFile, JSON.stringify({ schemaVersion: 2, inputHash: "x" }));
    expect(readManifest(cacheFile)).toBeNull();
  });
});

describe("frontend build gate", () => {
  it("builds when dist is missing or the manifest is absent", () => {
    const root = makeFixture();
    const cacheFile = join(root, "cache", "frontend-build.json");
    const distIndex = join(root, "dist", "index.html");

    expect(shouldSkipFrontendBuild({ root, cacheFile, distIndex }).reason).toBe(
      "dist-missing",
    );

    makeDist(root);
    expect(shouldSkipFrontendBuild({ root, cacheFile, distIndex }).reason).toBe(
      "cache-missing",
    );
  });

  it("skips only when the input hash matches the manifest", () => {
    const root = makeFixture();
    const cacheFile = join(root, "cache", "frontend-build.json");
    const distIndex = makeDist(root);
    writeManifest(cacheFile, computeFrontendHash(root));

    expect(shouldSkipFrontendBuild({ root, cacheFile, distIndex })).toEqual({
      skip: true,
      reason: "up-to-date",
      hash: computeFrontendHash(root),
    });

    writeFileSync(join(root, "src", "app.ts"), "export const value = 3;\n");
    expect(shouldSkipFrontendBuild({ root, cacheFile, distIndex }).reason).toBe(
      "hash-changed",
    );
  });

  it("honours --force and corrupt cache", () => {
    const root = makeFixture();
    const cacheFile = join(root, "cache", "frontend-build.json");
    const distIndex = makeDist(root);
    writeManifest(cacheFile, computeFrontendHash(root));

    expect(
      shouldSkipFrontendBuild({ root, cacheFile, distIndex, force: true }),
    ).toEqual({
      skip: false,
      reason: "force",
      hash: null,
    });

    writeFileSync(cacheFile, "broken");
    expect(shouldSkipFrontendBuild({ root, cacheFile, distIndex }).reason).toBe(
      "cache-missing",
    );
  });
});

describe("frontend build lock", () => {
  it("rejects a second live build and releases cleanly", () => {
    const root = makeFixture();
    const lockFile = join(root, "cache", "build.lock");
    const handle = acquireBuildLock(lockFile);
    expect(existsSync(lockFile)).toBe(true);

    expect(() => acquireBuildLock(lockFile)).toThrowError(/另一个构建正在进行/);

    releaseBuildLock(handle);
    expect(existsSync(lockFile)).toBe(false);

    const again = acquireBuildLock(lockFile);
    releaseBuildLock(again);
  });

  it("reclaims a stale lock whose process is gone or expired", () => {
    const root = makeFixture();
    const lockFile = join(root, "cache", "build.lock");
    mkdirSync(join(root, "cache"), { recursive: true });

    writeFileSync(
      lockFile,
      JSON.stringify({
        pid: 999999,
        startedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      }),
    );
    const handle = acquireBuildLock(lockFile);
    expect(JSON.parse(readFileSync(lockFile, "utf8")).pid).toBe(process.pid);
    releaseBuildLock(handle);
  });

  it("reclaims an expired lock even if the pid is still alive", () => {
    const root = makeFixture();
    const lockFile = join(root, "cache", "build.lock");
    mkdirSync(join(root, "cache"), { recursive: true });
    writeFileSync(
      lockFile,
      JSON.stringify({
        pid: process.pid,
        startedAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      }),
    );

    const handle = acquireBuildLock(lockFile);
    releaseBuildLock(handle);
  });
});

describe("cross-platform build entry", () => {
  it("cross-compiles the Windows target off Windows, builds natively on Windows", () => {
    expect(isCrossCompile("linux")).toBe(true);
    expect(isCrossCompile("darwin")).toBe(true);
    expect(isCrossCompile("win32")).toBe(false);
    expect(buildArgs("app", "linux")).toEqual([
      "run", "tauri", "--", "build",
      "--runner", "cargo-xwin", "--target", WINDOWS_TARGET,
      "--no-bundle",
    ]);
    expect(buildArgs("installer", "linux")).toEqual([
      "run", "tauri", "--", "build",
      "--runner", "cargo-xwin", "--target", WINDOWS_TARGET,
    ]);
    expect(buildArgs("installer", "win32")).toEqual(["run", "tauri", "--", "build"]);
  });

  it("resolves and validates the update channel", () => {
    expect(resolveChannel("")).toBe("stable");
    expect(resolveChannel(undefined)).toBe("stable");
    expect(resolveChannel(" dev ")).toBe("dev");
    expect(() => resolveChannel("beta")).toThrow(/OSMR_CHANNEL/);
  });

  it("validates the update base prefix", () => {
    expect(validateBase("")).toBe("");
    expect(validateBase(" http://10.0.0.5:8730 ")).toBe("http://10.0.0.5:8730");
    expect(validateBase("https://updates.example.com")).toBe("https://updates.example.com");
    expect(() => validateBase("10.0.0.5:8730")).toThrow(/OSMR_UPDATE_BASE/);
  });

  it("injects cross-compile and channel env without dropping the base", () => {
    const env = buildEnv(
      { OSMR_CHANNEL: "dev", OSMR_UPDATE_BASE: "http://10.0.0.5:8730" },
      "linux",
    );
    expect(env).toMatchObject({
      OSMR_CHANNEL: "dev",
      OSMR_UPDATE_BASE: "http://10.0.0.5:8730",
      CI: "true",
      XWIN_ARCH: "x86_64",
    });
    expect(buildEnv({}, "win32")).toEqual({ OSMR_CHANNEL: "stable" });
  });
});
