import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanEventHandlers, WatchEventHandlers } from "../src/api/events";
import type { ScanIdResponse, TreeEntry, WorkspaceInfo } from "../src/types/ipc";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  openFile: vi.fn(),
  resolveOpenPath: vi.fn(),
  takeOpenRequests: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
  workspaceRegistry: vi.fn(),
  workspaceRegistryRemove: vi.fn(),
}));

const events = vi.hoisted(() => ({
  scan: null as ScanEventHandlers | null,
  watch: null as WatchEventHandlers | null,
}));

vi.mock("../src/api/events", () => ({
  subscribeScanEvents: vi.fn(async (handlers: ScanEventHandlers) => {
    events.scan = handlers;
    return () => {
      events.scan = null;
    };
  }),
  subscribeWatchEvents: vi.fn(async (handlers: WatchEventHandlers) => {
    events.watch = handlers;
    return () => {
      events.watch = null;
    };
  }),
}));

import * as commands from "../src/api/commands";
import { useWorkspace } from "../src/features/workspace/useWorkspace";

const WORKSPACE: WorkspaceInfo = {
  rootPath: "D:\\ws",
  displayPath: "D:\\ws",
  openedAt: 42,
  status: "idle",
  kind: "local",
};

function file(id: string, parentId: string | null = null): TreeEntry {
  return { id, parentId, kind: "file", name: id.split("/").pop() ?? id, relativePath: id };
}

function dir(id: string, parentId: string | null = null): TreeEntry {
  return { id, parentId, kind: "directory", name: id.split("/").pop() ?? id, relativePath: id };
}

let resolveScan: ((value: ScanIdResponse) => void) | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  events.scan = null;
  events.watch = null;
  resolveScan = undefined;
  vi.mocked(commands.openWorkspace).mockResolvedValue(WORKSPACE);
  vi.mocked(commands.workspaceRegistry).mockResolvedValue({ entries: [] });
  vi.mocked(commands.workspaceRegistryRemove).mockResolvedValue(undefined);
  vi.mocked(commands.takeOpenRequests).mockResolvedValue([]);
  vi.mocked(commands.scanWorkspace).mockImplementation(
    () =>
      new Promise<ScanIdResponse>((resolve) => {
        resolveScan = resolve;
      }),
  );
  vi.mocked(commands.cancelScan).mockResolvedValue(undefined);
});

/** 打开工作区并立即结束扫描,得到 ready 状态的树。 */
async function openAndSettle() {
  const hook = renderHook(() => useWorkspace());
  await waitFor(() => expect(events.watch).not.toBeNull());
  const watch = events.watch as WatchEventHandlers;

  let opening: Promise<boolean> | undefined;
  act(() => {
    opening = hook.result.current.openWorkspace(WORKSPACE.rootPath);
  });
  await waitFor(() => expect(resolveScan).toBeDefined());
  await act(async () => {
    resolveScan?.({ scanId: "scan-1" });
    await opening;
  });
  act(() => {
    (events.scan as ScanEventHandlers).onFinished?.({
      scanId: "scan-1",
      directoriesScanned: 1,
      filesFound: 0,
      warningCount: 0,
      elapsedMs: 0,
    });
  });
  return { hook, watch };
}

describe("workspace watching", () => {
  it("merges watch entries into the tree", async () => {
    const { hook, watch } = await openAndSettle();
    act(() => {
      watch.onEntries?.({
        openedAt: 42,
        entries: [dir("docs"), file("docs/a.md", "docs")],
      });
    });
    const ids = new Set(hook.result.current.entries.map((e) => e.id));
    expect(ids.has("docs")).toBe(true);
    expect(ids.has("docs/a.md")).toBe(true);
    expect(hook.result.current.fileCount).toBe(1);
  });

  it("deletes entries and prunes orphan ancestors", async () => {
    const { hook, watch } = await openAndSettle();
    act(() => {
      watch.onEntries?.({
        openedAt: 42,
        entries: [dir("docs"), file("docs/a.md", "docs")],
      });
    });
    act(() => {
      watch.onDeleted?.({ openedAt: 42, paths: ["docs/a.md"] });
    });
    expect(hook.result.current.entries).toEqual([]);
  });

  it("renames subtree prefixes on id and parentId", async () => {
    const { hook, watch } = await openAndSettle();
    act(() => {
      watch.onEntries?.({
        openedAt: 42,
        entries: [dir("docs"), file("docs/a.md", "docs"), dir("docs/sub"), file("docs/sub/b.md", "docs/sub")],
      });
    });
    act(() => {
      watch.onRenamed?.({
        openedAt: 42,
        renames: [{ from: "docs", to: "notes" }],
      });
    });
    const ids = new Set(hook.result.current.entries.map((e) => e.id));
    expect(ids.has("notes/sub/b.md")).toBe(true);
    expect(ids.has("docs/a.md")).toBe(false);
    expect(hook.result.current.entries.find((e) => e.id === "notes/sub/b.md")?.parentId).toBe("notes/sub");
  });

  it("rejects events from a stale generation", async () => {
    const { hook, watch } = await openAndSettle();
    act(() => {
      watch.onEntries?.({
        openedAt: 41,
        entries: [file("ghost.md")],
      });
    });
    expect(hook.result.current.entries).toEqual([]);
  });

  it("ignores changed events this round (reserved line)", async () => {
    const { hook, watch } = await openAndSettle();
    act(() => {
      watch.onChanged?.({
        openedAt: 42,
        changes: [{ relativePath: "a.md", semantic: "modified" }],
      });
    });
    expect(hook.result.current.entries).toEqual([]);
  });

  it("triggers a full refresh on rescan", async () => {
    const { watch } = await openAndSettle();
    act(() => {
      watch.onRescan?.({ openedAt: 42 });
    });
    await waitFor(() => expect(commands.cancelScan).toHaveBeenCalled());
    expect(commands.scanWorkspace).toHaveBeenCalledTimes(2);
  });
});