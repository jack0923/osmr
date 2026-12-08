import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertNotDowngrade,
  buildManifest,
  compareVersions,
  parseArgs,
  publishLocal,
  readProjectVersion,
  readPublishedVersion,
  runMain,
} from "../scripts/publish-update.mjs";

const fixtures: string[] = [];

function tempDir(prefix = "osmr-publish-test-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  fixtures.push(dir);
  return dir;
}

function makeProject(
  version: string,
  overrides: {
    packageVersion?: string;
    cargoVersion?: string;
    tauriVersion?: string;
  } = {},
): string {
  const root = tempDir("osmr-project-");
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "fixture", version: overrides.packageVersion ?? version }),
  );
  writeFileSync(
    join(root, "src-tauri", "Cargo.toml"),
    `[package]\nname = "fixture"\nversion = "${overrides.cargoVersion ?? version}"\n\n[dependencies]\n`,
  );
  writeFileSync(
    join(root, "src-tauri", "tauri.conf.json"),
    JSON.stringify({ version: overrides.tauriVersion ?? version }),
  );
  return root;
}

function makeArtifact(
  dir: string,
  name = "OpenSpecMarkdownReader_0.2.0-dev.4_x64-setup.exe",
) {
  const path = join(dir, name);
  writeFileSync(path, "fake-nsis-installer-bytes");
  writeFileSync(`${path}.sig`, "c2lnbmF0dXJl\n");
  return path;
}

function writePublished(outDir: string, channel: string, version: string): void {
  const dir = join(outDir, "updates", channel);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "latest.json"), JSON.stringify({ version, platforms: {} }));
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    rmSync(fixture, { recursive: true, force: true });
  }
});

describe("publish-update versions", () => {
  it("orders stable and prerelease versions by semver precedence", () => {
    expect(compareVersions("1.0.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("0.2.0-dev.4", "0.2.0-dev.10")).toBeLessThan(0);
    expect(compareVersions("0.2.0", "0.2.0-dev.9")).toBeGreaterThan(0);
    expect(compareVersions("0.2.0-dev.1", "0.2.0-dev.1")).toBe(0);
    expect(compareVersions("0.2.0-alpha", "0.2.0-alpha.1")).toBeLessThan(0);
  });

  it("requires the three version homes to agree", () => {
    const root = makeProject("0.2.0-dev.4");
    expect(readProjectVersion(root)).toBe("0.2.0-dev.4");

    const mismatched = makeProject("0.2.0-dev.4", {
      tauriVersion: "0.2.0-dev.5",
    });
    expect(() => readProjectVersion(mismatched)).toThrowError(/版本号不一致/);
  });

  it("refuses downgrades but allows equal or newer versions", () => {
    expect(() => assertNotDowngrade("0.2.0-dev.3", "0.2.0-dev.4")).toThrowError(
      /低于同通道已发布版本/,
    );
    expect(() => assertNotDowngrade("0.2.0-dev.4", "0.2.0-dev.4")).not.toThrow();
    expect(() => assertNotDowngrade("0.2.0", "0.2.0-dev.4")).not.toThrow();
    expect(() => assertNotDowngrade("0.1.0", null)).not.toThrow();
  });
});

describe("publish-update manifest", () => {
  it("expands the artifact URL from the build-time base", () => {
    const manifest = buildManifest({
      version: "0.2.0-dev.4",
      notes: "  改进阅读体验。  ",
      channel: "dev",
      base: "http://10.0.0.5:8730/",
      artifactName: "osmr-setup.exe",
      signature: " c2ln\n",
      publishedAt: new Date("2026-12-08T00:00:00Z"),
    });

    expect(manifest.version).toBe("0.2.0-dev.4");
    expect(manifest.notes).toBe("改进阅读体验。");
    expect(manifest.pub_date).toBe("2026-12-08T00:00:00.000Z");
    expect(manifest.platforms["windows-x86_64"].signature).toBe("c2ln");
    expect(manifest.platforms["windows-x86_64"].url).toBe(
      "http://10.0.0.5:8730/updates/dev/artifacts/osmr-setup.exe",
    );
  });

  it("omits empty notes", () => {
    const manifest = buildManifest({
      version: "0.2.0",
      notes: "   ",
      channel: "stable",
      base: "https://updates.example.com",
      artifactName: "osmr-setup.exe",
      signature: "sig",
    });
    expect("notes" in manifest).toBe(false);
  });
});

describe("publish-update local writes", () => {
  it("writes the artifact before the manifest and leaves no temp files", () => {
    const dir = tempDir();
    const artifact = makeArtifact(dir);
    const outDir = join(dir, "srv");
    const manifest = buildManifest({
      version: "0.2.0-dev.4",
      channel: "dev",
      base: "http://127.0.0.1:8730",
      artifactName: "OpenSpecMarkdownReader_0.2.0-dev.4_x64-setup.exe",
      signature: readFileSync(`${artifact}.sig`, "utf8"),
    });

    expect(readPublishedVersion(outDir, "dev")).toBeNull();
    const result = publishLocal({
      outDir,
      channel: "dev",
      artifactPath: artifact,
      manifest,
    });

    expect(readFileSync(result.artifact, "utf8")).toBe("fake-nsis-installer-bytes");
    expect(readPublishedVersion(outDir, "dev")).toBe("0.2.0-dev.4");
    expect(
      readdirSync(join(outDir, "updates", "dev")).filter((name) =>
        name.endsWith(".tmp"),
      ),
    ).toEqual([]);
    expect(
      readdirSync(join(outDir, "updates", "dev", "artifacts")).filter((name) =>
        name.endsWith(".tmp"),
      ),
    ).toEqual([]);
  });

  it("writes the artifact even when the manifest cannot be replaced", () => {
    const dir = tempDir();
    const artifact = makeArtifact(dir);
    const outDir = join(dir, "srv");
    // A directory at latest.json makes the final rename fail after the copy.
    const latestPath = join(outDir, "updates", "dev", "latest.json");
    mkdirSync(latestPath, { recursive: true });

    expect(() =>
      publishLocal({
        outDir,
        channel: "dev",
        artifactPath: artifact,
        manifest: buildManifest({
          version: "0.2.0-dev.4",
          channel: "dev",
          base: "http://127.0.0.1:8730",
          artifactName: "OpenSpecMarkdownReader_0.2.0-dev.4_x64-setup.exe",
          signature: "sig",
        }),
      }),
    ).toThrow();
    expect(
      existsSync(
        join(
          outDir,
          "updates",
          "dev",
          "artifacts",
          "OpenSpecMarkdownReader_0.2.0-dev.4_x64-setup.exe",
        ),
      ),
    ).toBe(true);
  });
});

describe("publish-update CLI", () => {
  it("rejects unknown or incomplete arguments", () => {
    expect(() => parseArgs(["--bogus", "x"])).toThrowError(/未知参数/);
    expect(() => parseArgs(["--artifact"])).toThrowError(/缺少值/);
  });

  it("publishes through runMain and rejects a lower version", () => {
    const dir = tempDir();
    const artifact = makeArtifact(dir);
    const outDir = join(dir, "srv");
    const args = [
      "--artifact",
      artifact,
      "--channel",
      "dev",
      "--base",
      "http://127.0.0.1:8730",
      "--out",
      outDir,
    ];
    const version = readProjectVersion();

    writePublished(outDir, "dev", "9.0.0");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(runMain(args)).toBe(1);
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining("低于同通道已发布版本"),
    );
    expect(readPublishedVersion(outDir, "dev")).toBe("9.0.0");
    expect(existsSync(join(outDir, "updates", "dev", "artifacts"))).toBe(false);

    writePublished(outDir, "dev", "0.0.1");
    errors.mockClear();
    expect(runMain(args)).toBe(0);
    expect(readPublishedVersion(outDir, "dev")).toBe(version);
  });

  it("requires a base URL and a publish target", () => {
    const dir = tempDir();
    const artifact = makeArtifact(dir);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(runMain(["--artifact", artifact, "--out", join(dir, "a")])).toBe(1);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("OSMR_UPDATE_BASE"));

    expect(runMain(["--artifact", artifact, "--base", "http://127.0.0.1:8730"])).toBe(
      1,
    );
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("--out"));
  });
});
