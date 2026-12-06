import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanEventHandlers } from "../src/api/events";
import type { ScanIdResponse, TreeEntry, WorkspaceInfo } from "../src/types/ipc";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
}));

const events = vi.hoisted(() => ({
  handlers: null as ScanEventHandlers | null,
}));

vi.mock("../src/api/events", () => ({
  subscribeScanEvents: vi.fn(async (handlers: ScanEventHandlers) => {
    events.handlers = handlers;
    return () => {
      events.handlers = null;
    };
  }),
}));

import * as commands from "../src/api/commands";
import { useWorkspace } from "../src/features/workspace/useWorkspace";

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
