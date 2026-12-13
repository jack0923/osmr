import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanEventHandlers, WatchEventHandlers } from "../src/api/events";
import type {
  ScanIdResponse,
  WorkspaceInfo,
  WorkspaceRegistryEntry,
} from "../src/types/ipc";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  openRemoteWorkspace: vi.fn(),
  openFile: vi.fn(),
  resolveOpenPath: vi.fn(),
  takeOpenRequests: vi.fn(),
  workspaceRegistryMarkUnavailable: vi.fn(),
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
};

function entry(overrides: Partial<WorkspaceRegistryEntry> = {}): WorkspaceRegistryEntry {
  return {
    key: "k1",
    displayPath: "D:\\ws",
    lastOpenedAt: 1_700_000_000_000,
    available: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  events.scan = null;
  events.watch = null;
  vi.mocked(commands.openWorkspace).mockResolvedValue(WORKSPACE);
  vi.mocked(commands.scanWorkspace).mockResolvedValue({ scanId: "restore-scan" } satisfies ScanIdResponse);
  vi.mocked(commands.cancelScan).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceRegistryMarkUnavailable).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceRegistryRemove).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceDataGet).mockResolvedValue(null);
  vi.mocked(commands.workspaceDataSet).mockResolvedValue(undefined);
  vi.mocked(commands.takeOpenRequests).mockResolvedValue([]);
});

describe("启动恢复", () => {
  it("有可用记录时自动恢复最近一条并进入扫描", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        entry({ key: "k1", displayPath: "D:\\ws" }),
        entry({ key: "k2", displayPath: "D:\\older", available: false }),
      ],
    });

    renderHook(() => useWorkspace());

    await waitFor(() => expect(commands.openWorkspace).toHaveBeenCalledWith("D:\\ws"));
    await waitFor(() => expect(commands.scanWorkspace).toHaveBeenCalled());
  });

  it("全部条目失效时不恢复,列表照常展示", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1", available: false })],
    });

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() => expect(result.current.recent).toHaveLength(1));
    expect(commands.openWorkspace).not.toHaveBeenCalled();
    expect(result.current.workspace).toBeNull();
  });

  it("无记录时安静留在空状态", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({ entries: [] });

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() => expect(result.current.recent).toHaveLength(0));
    expect(commands.openWorkspace).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it("注册表读取失败时安静回退,不产生报错", async () => {
    vi.mocked(commands.workspaceRegistry).mockRejectedValue(new Error("store down"));

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() => expect(result.current.recent).toHaveLength(0));
    expect(commands.openWorkspace).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });
});

describe("最近列表移除", () => {
  it("移除成功后列表即时刷新且不再包含该条目", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        entry({ key: "k1", displayPath: "D:\\one" }),
        entry({ key: "k2", displayPath: "D:\\two" }),
      ],
    });

    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.recent).toHaveLength(2));

    await act(async () => {
      await result.current.removeRecent("k1");
    });

    expect(commands.workspaceRegistryRemove).toHaveBeenCalledWith("k1");
    expect(result.current.recent.map((item) => item.key)).toEqual(["k2"]);
  });

  it("移除失败时列表保持原样", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1" })],
    });
    vi.mocked(commands.workspaceRegistryRemove).mockRejectedValue(new Error("write failed"));

    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.recent).toHaveLength(1));

    await act(async () => {
      await result.current.removeRecent("k1");
    });

    expect(result.current.recent).toHaveLength(1);
  });
});

describe("工作现场恢复", () => {
  const SESSION = {
    version: 1,
    documents: [
      {
        relativePath: "docs/a.md",
        contentHash: "hash-a",
        scrollTop: 1234,
        selection: { anchor: 3, focus: 9 },
      },
    ],
    activeIndex: 0,
  };
  const LAST_DOCUMENT = { version: 1, relativePaths: ["other.md", "docs/b.md"] };

  it("打开工作区后读取现场快照并暴露活动文档位置", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1", displayPath: "D:\\ws" })],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session" ? SESSION : null,
    );

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(result.current.restoredReading).toEqual({
        relativePath: "docs/a.md",
        session: SESSION.documents[0],
      }),
    );
    expect(commands.workspaceDataGet).toHaveBeenCalledWith("reading-session");
    // 有有效快照时不读取 last-document 回退。
    expect(commands.workspaceDataGet).not.toHaveBeenCalledWith("last-document");

    act(() => {
      result.current.clearRestoredReading();
    });
    expect(result.current.restoredReading).toBeNull();
  });

  it("无现场快照时回退 last-document 末项且不还原位置", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1", displayPath: "D:\\ws" })],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "last-document" ? LAST_DOCUMENT : null,
    );

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(result.current.restoredReading).toEqual({
        relativePath: "docs/b.md",
        session: null,
      }),
    );
    expect(commands.workspaceDataGet).toHaveBeenCalledWith("reading-session");
    expect(commands.workspaceDataGet).toHaveBeenCalledWith("last-document");
  });

  it("快照损坏时安静回退到最后文档", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1" })],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session"
        ? { ...SESSION, version: 2 }
        : LAST_DOCUMENT,
    );

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(result.current.restoredReading).toEqual({
        relativePath: "docs/b.md",
        session: null,
      }),
    );
  });

  it("快照与最后文档都无时保持待选态", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1" })],
    });
    vi.mocked(commands.workspaceDataGet).mockResolvedValue(null);

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(commands.workspaceDataGet).toHaveBeenCalledWith("last-document"),
    );
    await act(async () => {});
    expect(result.current.restoredReading).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("读取现场失败时静默不报错", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [entry({ key: "k1" })],
    });
    vi.mocked(commands.workspaceDataGet).mockRejectedValue(new Error("store down"));

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(commands.workspaceDataGet).toHaveBeenCalledWith("last-document"),
    );
    await act(async () => {});
    expect(result.current.restoredReading).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("无可用条目时不读取现场", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({ entries: [] });

    renderHook(() => useWorkspace());

    await act(async () => {});
    expect(commands.workspaceDataGet).not.toHaveBeenCalled();
  });

  it("手动打开工作区同样读取现场并衔接", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({ entries: [] });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session" ? SESSION : null,
    );

    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.recent).toHaveLength(0));

    await act(async () => {
      await result.current.openWorkspace("D:\\manual");
    });

    expect(commands.workspaceDataGet).toHaveBeenCalledWith("reading-session");
    expect(result.current.restoredReading).toEqual({
      relativePath: "docs/a.md",
      session: SESSION.documents[0],
    });
  });
});
describe("远程工作区自动恢复", () => {
  it("远程条目经连接标识与远程路径恢复并进入扫描", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        entry({
          key: "r1",
          displayPath: "dev@build-01  /srv/project",
          connectionId: "c1",
          remotePath: "/srv/project",
        }),
      ],
    });
    vi.mocked(commands.openRemoteWorkspace).mockResolvedValue({
      rootPath: "/srv/project",
      displayPath: "dev@build-01  /srv/project",
      openedAt: 2,
      status: "idle",
      kind: "remote",
    });

    renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(commands.openRemoteWorkspace).toHaveBeenCalledWith(
        "c1",
        "/srv/project",
      ),
    );
    await waitFor(() => expect(commands.scanWorkspace).toHaveBeenCalled());
    expect(commands.openWorkspace).not.toHaveBeenCalled();
  });

  it("远程恢复失败安静回退空状态并标记条目不可用", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        entry({
          key: "r1",
          displayPath: "dev@build-01  /srv/project",
          connectionId: "c1",
          remotePath: "/srv/project",
        }),
      ],
    });
    vi.mocked(commands.openRemoteWorkspace).mockRejectedValue({
      code: "CONNECTION_FAILED",
      message: "unreachable",
    });

    const { result } = renderHook(() => useWorkspace());

    await waitFor(() =>
      expect(commands.workspaceRegistryMarkUnavailable).toHaveBeenCalledWith("r1"),
    );
    expect(result.current.workspace).toBeNull();
    expect(result.current.error).toBeNull();
    expect(commands.scanWorkspace).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(result.current.recent[0]?.available).toBe(false),
    );
  });
});
