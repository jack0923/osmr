// 单文件会话与启动打开请求:父目录授权、零扫描、不登记、现场按请求文件恢复。
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanEventHandlers, WatchEventHandlers } from "../src/api/events";
import type { OpenFileResponse, TreeEntry, WorkspaceInfo } from "../src/types/ipc";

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
  workspaceDataGet: vi.fn(),
  workspaceDataSet: vi.fn(),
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
  openedAt: 1,
  status: "idle",
  kind: "local",
  mode: "folder",
  singleFile: null,
};

const FILE_ENTRY: TreeEntry = {
  id: "a.md",
  parentId: null,
  kind: "file",
  name: "a.md",
  relativePath: "a.md",
};

const FILE_RESPONSE: OpenFileResponse = {
  workspace: {
    rootPath: "C:\\notes",
    displayPath: "C:\\notes",
    openedAt: 5,
    status: "ready",
    kind: "local",
    mode: "singleFile",
    singleFile: "a.md",
  },
  file: FILE_ENTRY,
};

function entry() {
  return {
    key: "k1",
    displayPath: "D:\\ws",
    lastOpenedAt: 1,
    available: true,
    connectionId: null,
    remotePath: null,
  };
}

function sessionFor(relativePath: string, scrollTop = 0) {
  return {
    version: 1,
    documents: [{ relativePath, contentHash: "hash", scrollTop, selection: null }],
    activeIndex: 0,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  events.scan = null;
  events.watch = null;
  vi.mocked(commands.workspaceRegistry).mockResolvedValue({ entries: [] });
  vi.mocked(commands.takeOpenRequests).mockResolvedValue([]);
  vi.mocked(commands.workspaceDataGet).mockResolvedValue(null);
  vi.mocked(commands.workspaceDataSet).mockResolvedValue(undefined);
  vi.mocked(commands.scanWorkspace).mockResolvedValue({ scanId: "scan-1" });
  vi.mocked(commands.cancelScan).mockResolvedValue(undefined);
  vi.mocked(commands.openWorkspace).mockResolvedValue(WORKSPACE);
  vi.mocked(commands.openFile).mockResolvedValue(FILE_RESPONSE);
});

describe("启动打开请求", () => {
  it("独立文件的启动请求进入单文件会话并跳过自动恢复", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry()],
    });
    vi.mocked(commands.takeOpenRequests).mockResolvedValue(["C:\\notes\\a.md"]);
    vi.mocked(commands.resolveOpenPath).mockResolvedValue({
      kind: "standaloneFile",
      path: "C:\\notes\\a.md",
    });

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(commands.openFile).toHaveBeenCalledWith("C:\\notes\\a.md"),
    );
    await waitFor(() => expect(result.current.workspace?.singleFile).toBe("a.md"));
    expect(commands.openWorkspace).not.toHaveBeenCalled();
    expect(commands.scanWorkspace).not.toHaveBeenCalled();
    expect(result.current.entries).toEqual([FILE_ENTRY]);
    expect(result.current.scanFinished).toBe(true);
    await waitFor(() =>
      expect(result.current.restoredReading).toEqual({
        relativePath: "a.md",
        session: null,
      }),
    );
  });

  it("单文件会话恢复父目录容器中该文件的位置", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry()],
    });
    vi.mocked(commands.takeOpenRequests).mockResolvedValue(["C:\\notes\\a.md"]);
    vi.mocked(commands.resolveOpenPath).mockResolvedValue({
      kind: "standaloneFile",
      path: "C:\\notes\\a.md",
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session" ? sessionFor("a.md", 240) : null,
    );

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(result.current.restoredReading).toEqual({
        relativePath: "a.md",
        session: {
          relativePath: "a.md",
          contentHash: "hash",
          scrollTop: 240,
          selection: null,
        },
      }),
    );
  });

  it("已知工作区内的文件请求切换工作区并只恢复该文件的现场", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry()],
    });
    vi.mocked(commands.takeOpenRequests).mockResolvedValue(["D:\\ws\\docs\\a.md"]);
    vi.mocked(commands.resolveOpenPath).mockResolvedValue({
      kind: "workspaceFile",
      rootPath: "D:\\ws",
      displayPath: "D:\\ws",
      relativePath: "docs/a.md",
      current: false,
    });
    // 该工作区上次阅读的是另一个文档:不得套用为请求文件的现场。
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session" ? sessionFor("other.md", 99) : null,
    );

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() => expect(commands.openWorkspace).toHaveBeenCalledWith("D:\\ws"));
    await waitFor(() => expect(commands.scanWorkspace).toHaveBeenCalled());
    await waitFor(() =>
      expect(result.current.restoredReading).toEqual({
        relativePath: "docs/a.md",
        session: null,
      }),
    );
  });

  it("启动请求无效时回退到最近工作区恢复", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry()],
    });
    vi.mocked(commands.takeOpenRequests).mockResolvedValue(["D:\\gone.md"]);
    vi.mocked(commands.resolveOpenPath).mockRejectedValue({
      code: "NOT_FOUND",
      message: "路径不存在",
    });

    renderHook(() => useWorkspace());

    await waitFor(() => expect(commands.openWorkspace).toHaveBeenCalledWith("D:\\ws"));
  });

  it("多个启动路径跳过不受支持项并处理首个受支持者", async () => {
    vi.mocked(commands.takeOpenRequests).mockResolvedValue([
      "a.txt",
      "C:\\notes\\b.md",
      "c.md",
    ]);
    vi.mocked(commands.resolveOpenPath).mockImplementation(async (path) => {
      if (path === "a.txt") {
        throw Object.assign(new Error("unsupported"), {
          code: "UNSUPPORTED_MEDIA_TYPE",
        });
      }
      return { kind: "standaloneFile", path };
    });

    renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(commands.openFile).toHaveBeenCalledWith("C:\\notes\\b.md"),
    );
    expect(commands.resolveOpenPath).toHaveBeenCalledTimes(2);
    expect(commands.resolveOpenPath).toHaveBeenNthCalledWith(1, "a.txt");
    expect(commands.resolveOpenPath).toHaveBeenNthCalledWith(
      2,
      "C:\\notes\\b.md",
    );
  });

  it("多个启动路径均无效时回退到最近工作区恢复", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry()],
    });
    vi.mocked(commands.takeOpenRequests).mockResolvedValue(["a.txt", "b.md"]);
    vi.mocked(commands.resolveOpenPath).mockRejectedValue(new Error("unknown"));

    renderHook(() => useWorkspace());

    await waitFor(() => expect(commands.resolveOpenPath).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(commands.openWorkspace).toHaveBeenCalledWith("D:\\ws"),
    );
  });
});

describe("单文件会话", () => {
  it("直接打开文件只产生一个树条目且不扫描、不请求注册表", async () => {
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.recent).toEqual([]));

    let opened = false;
    await act(async () => {
      opened = await result.current.openFileSession("C:\\notes\\a.md");
    });

    expect(opened).toBe(true);
    expect(commands.openFile).toHaveBeenCalledWith("C:\\notes\\a.md");
    expect(commands.scanWorkspace).not.toHaveBeenCalled();
    expect(commands.workspaceRegistry).toHaveBeenCalledTimes(1);
    expect(result.current.entries).toEqual([FILE_ENTRY]);
    expect(result.current.workspace?.mode).toBe("singleFile");
    expect(result.current.fileCount).toBe(1);
    expect(result.current.scanFinished).toBe(true);
  });
});
