import { describe, expect, it } from "vitest";
import { matchPattern, parseArgs, runMain, selectSlices } from "../scripts/verify.mjs";

describe("verify pattern matching", () => {
  it("matches directory prefixes with wildcards", () => {
    expect(matchPattern("src/App.tsx", "src/**")).toBe(true);
    expect(matchPattern("tests/a.test.ts", "tests/**")).toBe(true);
    expect(matchPattern("src-tauri/src/scan.rs", "src/**")).toBe(false);
    expect(matchPattern("index.html", "index.html")).toBe(true);
  });

  it("matches partial names like PowerShell -like", () => {
    expect(matchPattern("tsconfig.node.json", "tsconfig*.json")).toBe(true);
    expect(matchPattern("tsconfig.json", "tsconfig*.json")).toBe(true);
    expect(matchPattern("package.json", "package-lock.json")).toBe(false);
  });

  it("is case-insensitive like PowerShell -like", () => {
    expect(matchPattern("SRC/App.tsx", "src/**")).toBe(true);
  });
});

describe("verify slice selection", () => {
  it("selects the frontend slice for src changes", () => {
    expect(selectSlices(["src/App.tsx"])).toMatchObject({
      runFrontend: true,
      runBuild: false,
      runRust: false,
      runPerf: false,
    });
  });

  it("adds the Vite build for vite config or index.html", () => {
    expect(selectSlices(["vite.config.ts"]).runBuild).toBe(true);
    expect(selectSlices(["index.html"]).runBuild).toBe(true);
    expect(selectSlices(["src/App.tsx"]).runBuild).toBe(false);
  });

  it("runs perf automatically for hot-path Rust files", () => {
    const selection = selectSlices(["src-tauri/src/scan.rs", "src-tauri/Cargo.toml"]);
    expect(selection.runRust).toBe(true);
    expect(selection.runPerf).toBe(true);
    expect(selection.perfReason).toBe("命中扫描/渲染热路径(自动)");
  });

  it("does not run perf for other Rust files", () => {
    const selection = selectSlices(["src-tauri/src/update/service.rs"]);
    expect(selection.runRust).toBe(true);
    expect(selection.runPerf).toBe(false);
  });

  it("honours --with-perf only when Rust changed", () => {
    expect(
      selectSlices(["src-tauri/src/update/service.rs"], { withPerf: true }),
    ).toMatchObject({
      runPerf: true,
      perfReason: "--with-perf 指定",
      withPerfSkipped: false,
    });

    expect(selectSlices(["src/App.tsx"], { withPerf: true })).toMatchObject({
      runPerf: false,
      withPerfSkipped: true,
    });
  });

  it("reports files outside every code slice", () => {
    const selection = selectSlices(["README.md", "src/App.tsx"]);
    expect(selection.uncovered).toEqual(["README.md"]);
  });
});

describe("verify arguments", () => {
  it("defaults to the full gate", () => {
    expect(parseArgs([])).toEqual({ mode: "full", withPerf: false });
  });

  it("accepts the PowerShell-style aliases", () => {
    expect(parseArgs(["-Mode", "quick"])).toEqual({
      mode: "quick",
      withPerf: false,
    });
    expect(parseArgs(["--mode=rust"])).toEqual({
      mode: "rust",
      withPerf: false,
    });
    expect(parseArgs(["-WithPerf"])).toEqual({
      mode: "full",
      withPerf: true,
    });
  });

  it("rejects invalid modes and unknown arguments", () => {
    expect(() => parseArgs(["--mode", "nope"])).toThrow("模式不合法");
    expect(() => parseArgs(["--mode"])).toThrow("缺少值");
    expect(() => parseArgs(["--wat"])).toThrow("未知参数");
  });

  it("prints usage for --help without running steps", () => {
    const lines: string[] = [];
    expect(runMain(["--help"], { log: (line) => lines.push(line) })).toBe(0);
    expect(lines.join("\n")).toContain("scripts/verify.mjs");
  });
});
