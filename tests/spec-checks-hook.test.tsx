import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent, TreeEntry } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  readDocument: vi.fn(),
}));

import * as commands from "../src/api/commands";
import { useSpecCheckResults } from "../src/features/spec-checks/useSpecCheckResults";

function file(relativePath: string): TreeEntry {
  return {
    id: relativePath,
    parentId: null,
    kind: "file",
    name: relativePath.split("/").at(-1) ?? relativePath,
    relativePath,
  };
}

function doc(path: string, content: string): DocumentContent {
  return {
    path,
    relativePath: path,
    content,
    hash: `hash-${content.length}`,
    eol: "lf",
    hadBom: false,
    sizeBytes: content.length,
    modifiedAt: 0,
    kind: "markdown",
    remoteSignature: null,
  };
}

const ENTRIES = [
  file("README.md"),
  file("openspec/changes/add-search/design.md"),
  file("openspec/changes/add-search/proposal.md"),
  file("openspec/changes/add-search/tasks.md"),
  file("openspec/changes/add-search/specs/search/spec.md"),
  file("openspec/specs/search/spec.md"),
];

const CONTENTS: Record<string, string> = {
  "openspec/changes/add-search/proposal.md": "## Why\n\nBecause.\n",
  "openspec/changes/add-search/tasks.md": "- [ ] search work\n",
  "openspec/changes/add-search/specs/search/spec.md":
    "## ADDED Requirements\n\n### Requirement: Search\n\nThe system must respond.\n",
  "openspec/specs/search/spec.md": "# Search\n",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(commands.readDocument).mockImplementation(async (path) => {
    const relative = path.replace(/^\/ws\d*\//, "").replace(/^D:\\ws\d*\//, "");
    return doc(path, CONTENTS[relative] ?? "");
  });
});

describe("useSpecCheckResults", () => {
  it("waits for scan readiness and reads only selected OpenSpec files", async () => {
    const { result, rerender } = renderHook(
      ({ ready }) =>
        useSpecCheckResults({
          entries: ENTRIES,
          rootPath: "/ws",
          ready,
        }),
      { initialProps: { ready: false } },
    );

    expect(result.current.status).toBe("loading");
    expect(commands.readDocument).not.toHaveBeenCalled();

    rerender({ ready: true });
    await waitFor(() => expect(result.current.status).toBe("ready"));

    const calledPaths = vi
      .mocked(commands.readDocument)
      .mock.calls.map(([path]) => path)
      .sort();
    expect(calledPaths).toEqual([
      "/ws/openspec/changes/add-search/proposal.md",
      "/ws/openspec/changes/add-search/specs/search/spec.md",
      "/ws/openspec/changes/add-search/tasks.md",
      "/ws/openspec/specs/search/spec.md",
    ]);
    expect(result.current.results.map((item) => item.id)).toEqual(["SL020"]);
    expect(result.current.error).toBeNull();
  });

  it("stays idle without a workspace and clears results while rescanning", async () => {
    const idle = renderHook(() =>
      useSpecCheckResults({ entries: [], rootPath: null, ready: false }),
    );
    expect(idle.result.current).toEqual({
      status: "idle",
      results: [],
      error: null,
    });
    expect(commands.readDocument).not.toHaveBeenCalled();

    const { result, rerender } = renderHook(
      ({ ready }) =>
        useSpecCheckResults({
          entries: ENTRIES,
          rootPath: "/ws",
          ready,
        }),
      { initialProps: { ready: true } },
    );
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.results).toHaveLength(1);

    rerender({ ready: false });
    expect(result.current).toEqual({
      status: "loading",
      results: [],
      error: null,
    });
  });

  it("tolerates an individual read failure and reports missing artifacts", async () => {
    vi.mocked(commands.readDocument).mockImplementation(async (path) => {
      if (path.endsWith("tasks.md")) throw new Error("gone");
      return doc(path, CONTENTS["openspec/changes/add-search/proposal.md"]);
    });
    const { result } = renderHook(() =>
      useSpecCheckResults({
        entries: [
          file("openspec/changes/add-search/proposal.md"),
          file("openspec/changes/add-search/tasks.md"),
        ],
        rootPath: "/ws",
        ready: true,
      }),
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.error).toBeNull();
    expect(result.current.results.map((item) => item.id)).toEqual(["SL002"]);
    expect(result.current.results[0].filePath).toBe(
      "openspec/changes/add-search/proposal.md",
    );
  });

  it("flags missing documents for a change folder with no relevant files", async () => {
    const folder: TreeEntry = {
      id: "openspec/changes/empty-change",
      parentId: "openspec/changes",
      kind: "directory",
      name: "empty-change",
      relativePath: "openspec/changes/empty-change",
    };
    const { result } = renderHook(() =>
      useSpecCheckResults({
        entries: [folder],
        rootPath: "/ws",
        ready: true,
      }),
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(commands.readDocument).not.toHaveBeenCalled();
    expect(result.current.results.map((item) => item.id)).toEqual(["SL001", "SL002"]);
  });

  it("reports an error state when every OpenSpec file read fails", async () => {
    vi.mocked(commands.readDocument).mockRejectedValue(new Error("读取失败"));
    const { result } = renderHook(() =>
      useSpecCheckResults({
        entries: [file("openspec/changes/add-search/proposal.md")],
        rootPath: "/ws",
        ready: true,
      }),
    );

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.results).toEqual([]);
    expect(result.current.error).toBe("读取失败");
  });

  it("discards stale results when switching workspaces", async () => {
    let resolveFirst: ((value: DocumentContent) => void) | undefined;
    vi.mocked(commands.readDocument).mockImplementation((path) => {
      if (path.startsWith("/ws1/")) {
        return new Promise<DocumentContent>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve(
        doc(
          path,
          "## ADDED Requirements\n\n### Requirement: Search\n\nThe system must respond.\n",
        ),
      );
    });

    const entries = [file("openspec/changes/add-search/specs/search/spec.md")];
    const { result, rerender } = renderHook(
      ({ rootPath }) =>
        useSpecCheckResults({
          entries,
          rootPath,
          ready: true,
        }),
      { initialProps: { rootPath: "/ws1" } },
    );

    await waitFor(() => expect(commands.readDocument).toHaveBeenCalledTimes(1));
    rerender({ rootPath: "/ws2" });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.results.map((item) => item.id)).toEqual([
      "SL001",
      "SL002",
      "SL020",
    ]);

    await act(async () => {
      resolveFirst?.(
        doc(
          "/ws1/openspec/changes/add-search/specs/search/spec.md",
          "## ADDED Requirements\n\n### Requirement: Search\n\nClean.\n",
        ),
      );
      await Promise.resolve();
    });
    expect(result.current.results.map((item) => item.id)).toEqual([
      "SL001",
      "SL002",
      "SL020",
    ]);
  });
});
