import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanEventHandlers, WatchEventHandlers } from "../src/api/events";
import type { ScanIdResponse, TreeEntry, WorkspaceInfo } from "../src/types/ipc";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
}));

const events = vi.hoisted(() => ({
  handlers: null as ScanEventHandlers | null,
  watchHandlers: null as WatchEventHandlers | null,
}));

vi.mock("../src/api/events", () => ({
  subscribeScanEvents: vi.fn(async (handlers: ScanEventHandlers) => {
    events.handlers = handlers;
    return () => {
      events.handlers = null;
    };
  }),
  subscribeWatchEvents: vi.fn(async (handlers: WatchEventHandlers) => {
    events.watchHandlers = handlers;
    return () => {
      events.watchHandlers = null;
    };
  }),
}));

import * as commands from "../src/api/commands";
import { useWorkspace } from "../src/features/workspace/useWorkspace";
import { presetPatterns } from "../src/features/workspace/scanExclusionPresets";
import { storageKey } from "../src/features/workspace/scanExclusionStorage";

const WORKSPACE: WorkspaceInfo = {
  rootPath: "D:\\ws",
  displayPath: "D:\\ws",
  openedAt: 1,
  status: "idle",
};

const FILE_ENTRY: TreeEntry = {
  id: "a.md",
  parentId: null,
  kind: "file",
  name: "a.md",
  relativePath: "a.md",
};

let resolveScan: ((value: ScanIdResponse) => void) | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  events.handlers = null;
  resolveScan = undefined;
  vi.mocked(commands.openWorkspace).mockResolvedValue(WORKSPACE);
  vi.mocked(commands.scanWorkspace).mockImplementation(
    () =>
      new Promise<ScanIdResponse>((resolve) => {
        resolveScan = resolve;
      }),
  );
  vi.mocked(commands.cancelScan).mockResolvedValue(undefined);
});

describe("workspace scanning", () => {
  it("does not stay in the scanning state when finish events arrive before the scan response", async () => {
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(events.handlers).not.toBeNull());
    const handlers = events.handlers as ScanEventHandlers;

    let opening: Promise<boolean> | undefined;
    act(() => {
      opening = result.current.openWorkspace(WORKSPACE.rootPath);
    });
    await waitFor(() => expect(commands.scanWorkspace).toHaveBeenCalled());

    // A fast scan can emit all of its events before the invoke response
    // carrying the scan id reaches the frontend.
    act(() => {
      handlers.onStarted?.({
        scanId: "scan-1",
        rootPath: WORKSPACE.rootPath,
        startedAt: 0,
      });
      handlers.onBatch?.({
        scanId: "scan-1",
        entries: [FILE_ENTRY],
        directoriesScanned: 1,
        filesFound: 1,
      });
      handlers.onFinished?.({
        scanId: "scan-1",
        directoriesScanned: 1,
        filesFound: 1,
        warningCount: 0,
        elapsedMs: 3,
      });
    });

    await act(async () => {
      resolveScan?.({ scanId: "scan-1" });
      await opening;
    });

    expect(result.current.isScanning).toBe(false);
    expect(result.current.scanFinished).toBe(true);
    expect(result.current.progress.filesFound).toBe(1);
  });

  it("keeps the scanning state until the finish event arrives", async () => {
    vi.mocked(commands.scanWorkspace).mockResolvedValue({ scanId: "scan-2" });

    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(events.handlers).not.toBeNull());
    const handlers = events.handlers as ScanEventHandlers;

    await act(async () => {
      await result.current.openWorkspace(WORKSPACE.rootPath);
    });

    act(() => {
      handlers.onStarted?.({
        scanId: "scan-2",
        rootPath: WORKSPACE.rootPath,
        startedAt: 0,
      });
      handlers.onBatch?.({
        scanId: "scan-2",
        entries: [FILE_ENTRY],
        directoriesScanned: 1,
        filesFound: 1,
      });
    });

    expect(result.current.isScanning).toBe(true);
    expect(result.current.progress.filesFound).toBe(1);

    act(() => {
      handlers.onFinished?.({
        scanId: "scan-2",
        directoriesScanned: 1,
        filesFound: 1,
        warningCount: 0,
        elapsedMs: 3,
      });
    });

    expect(result.current.isScanning).toBe(false);
    expect(result.current.scanFinished).toBe(true);
  });
});

describe("扫描排除规则下发", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  async function open(path: string): Promise<void> {
    vi.mocked(commands.scanWorkspace).mockResolvedValue({ scanId: "scan-exclude" });
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(events.handlers).not.toBeNull());
    await act(async () => {
      await result.current.openWorkspace(path);
    });
  }

  it("无项目级记录时下发预设列表", async () => {
    await open("D:\\proj-a");
    const calls = vi.mocked(commands.openWorkspace).mock.calls;
    expect(calls[0][0]).toBe("D:\\proj-a");
    expect(calls[0][1]).toEqual(presetPatterns());
  });

  it("有项目级记录时下发记录规则,整体取代预设", async () => {
    window.localStorage.setItem(
      storageKey("D:\\proj-b"),
      JSON.stringify({ version: 1, patterns: ["(^|/)target(/|$)"] }),
    );

    await open("D:\\proj-b");
    const calls = vi.mocked(commands.openWorkspace).mock.calls;
    expect(calls[0][1]).toEqual(["(^|/)target(/|$)"]);
  });

  it("记录损坏时退回预设", async () => {
    window.localStorage.setItem(storageKey("D:\\proj-c"), "{bad json");

    await open("D:\\proj-c");
    const calls = vi.mocked(commands.openWorkspace).mock.calls;
    expect(calls[0][1]).toEqual(presetPatterns());
  });

  it("记录不跨工作区生效:先开有记录的 A,再开无记录的 B", async () => {
    window.localStorage.setItem(
      storageKey("D:\\proj-b"),
      JSON.stringify({ version: 1, patterns: ["(^|/)target(/|$)"] }),
    );

    vi.mocked(commands.scanWorkspace).mockResolvedValue({ scanId: "scan-isolate" });
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(events.handlers).not.toBeNull());

    await act(async () => {
      await result.current.openWorkspace("D:\\proj-b");
    });
    await act(async () => {
      await result.current.openWorkspace("D:\\proj-a");
    });

    const calls = vi.mocked(commands.openWorkspace).mock.calls;
    // A 有记录 → 用记录;B 无记录 → 不沿用 A,退回预设。
    expect(calls[0][1]).toEqual(["(^|/)target(/|$)"]);
    expect(calls[1][1]).toEqual(presetPatterns());
  });
});
