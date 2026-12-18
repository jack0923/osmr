// 运行中打开请求:第二实例事件、窗口拖放、归属路由与未保存守卫的排序。
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeEntry, WorkspaceInfo } from "../src/types/ipc";

const harness = vi.hoisted(() => {
  const state = {
    openRequestHandler: null as (() => void) | null,
    dragDropHandler: null as ((event: { payload: unknown }) => void) | null,
  };

  const documentState = {
    document: null,
    mode: "readonly",
    editorText: "",
    baselineText: "",
    html: "",
    sessionId: null,
    isSaving: false,
    conflict: null,
    loading: false,
    error: null,
    isDirty: false,
    previewDegraded: false,
    openFile: vi.fn(async () => null),
    enterEdit: vi.fn(async () => false),
    changeText: vi.fn(),
    save: vi.fn(async () => true),
    exitEdit: vi.fn(),
    reloadFromDisk: vi.fn(),
    dismissConflict: vi.fn(),
    close: vi.fn(async () => {}),
    clearError: vi.fn(),
  };
  documentState.exitEdit.mockImplementation(async () => {
    documentState.isDirty = false;
  });

  const workspaceState = {
    workspace: null as WorkspaceInfo | null,
    entries: [] as TreeEntry[],
    isScanning: false,
    scanFinished: false,
    progress: { directoriesScanned: 0, filesFound: 0 },
    warnings: [],
    error: null,
    fileCount: 0,
    recent: [],
    restoredReading: null,
    openFolderDialog: vi.fn(),
    openFileDialog: vi.fn(async () => null),
    openWorkspace: vi.fn(async () => true),
    openFileSession: vi.fn(async () => true),
    openRemoteWorkspace: vi.fn(async () => {}),
    refreshRegistry: vi.fn(async () => {}),
    removeRecent: vi.fn(),
    clearRestoredReading: vi.fn(),
    refresh: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    clearError: vi.fn(),
  };

  const findState = {
    isOpen: false,
    query: "",
    activeIndex: -1,
    matchCount: 0,
    highlightedCount: 0,
    open: vi.fn(),
    close: vi.fn(),
    reset: vi.fn(),
    setQuery: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    reportResults: vi.fn(),
  };

  const appearanceState = { notice: null, clearNotice: vi.fn() };

  return {
    state,
    documentState,
    workspaceState,
    findState,
    appearanceState,
  };
});

vi.mock("../src/api/commands", () => ({
  acknowledgeCloseRequest: vi.fn(async () => undefined),
  openWorkspace: vi.fn(),
  openFile: vi.fn(),
  resolveOpenPath: vi.fn(),
  takeOpenRequests: vi.fn(async () => []),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
  readDocument: vi.fn(),
  renderMarkdown: vi.fn(),
  readImage: vi.fn(),
  beginEdit: vi.fn(),
  saveDocument: vi.fn(),
  endEdit: vi.fn(),
  listSystemFonts: vi.fn(),
  workspaceDataGet: vi.fn(async () => null),
  workspaceDataSet: vi.fn(async () => undefined),
}));

vi.mock("../src/api/events", () => ({
  subscribeOpenRequests: vi.fn(async (handler: () => void) => {
    harness.state.openRequestHandler = handler;
    return () => {
      harness.state.openRequestHandler = null;
    };
  }),
  subscribeScanEvents: vi.fn(async () => () => {}),
  subscribeWatchEvents: vi.fn(async () => () => {}),
  subscribeUpdateState: vi.fn(async () => () => {}),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: vi.fn(async () => () => {}),
    destroy: vi.fn(async () => {}),
    unminimize: vi.fn(async () => {}),
    setFocus: vi.fn(async () => {}),
  }),
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: vi.fn(async (handler: (event: { payload: unknown }) => void) => {
      harness.state.dragDropHandler = handler;
      return () => {
        harness.state.dragDropHandler = null;
      };
    }),
  }),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

vi.mock("../src/features/document/useDocument", () => ({
  useDocument: () => harness.documentState,
}));

vi.mock("../src/features/workspace/useWorkspace", () => ({
  useWorkspace: () => harness.workspaceState,
}));

vi.mock("../src/features/find/useFind", () => ({
  useFind: () => harness.findState,
}));

vi.mock("../src/features/settings/useAppearance", () => ({
  useAppearance: () => harness.appearanceState,
  AppearanceProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => null,
}));

import { resolveOpenPath, takeOpenRequests } from "../src/api/commands";
import { App } from "../src/App";
import { dismissToast } from "../src/lib/toast";

const WORKSPACE: WorkspaceInfo = {
  rootPath: "D:\\ws",
  displayPath: "D:\\ws",
  openedAt: 1,
  status: "idle",
  kind: "local",
  mode: "folder",
  singleFile: null,
};

async function triggerOpenRequest(paths: string[]) {
  await waitFor(() => expect(harness.state.openRequestHandler).not.toBeNull());
  vi.mocked(takeOpenRequests).mockResolvedValue(paths);
  await act(async () => {
    harness.state.openRequestHandler?.();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  harness.state.openRequestHandler = null;
  harness.state.dragDropHandler = null;
  harness.documentState.isDirty = false;
  harness.workspaceState.workspace = null;
  harness.workspaceState.entries = [];
  harness.workspaceState.fileCount = 0;
  vi.mocked(harness.documentState.openFile).mockResolvedValue(null);
  vi.mocked(harness.workspaceState.openWorkspace).mockResolvedValue(true);
  vi.mocked(harness.workspaceState.openFileSession).mockResolvedValue(true);
  vi.mocked(takeOpenRequests).mockResolvedValue([]);
  dismissToast();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("运行中打开请求", () => {
  it("文件夹请求按普通工作区打开", async () => {
    vi.mocked(resolveOpenPath).mockResolvedValue({
      kind: "directory",
      path: "D:\\new",
    });
    render(<App />);

    await triggerOpenRequest(["D:\\new"]);

    await waitFor(() =>
      expect(harness.workspaceState.openWorkspace).toHaveBeenCalledWith("D:\\new"),
    );
  });

  it("窗口拖放的文件按归属路由打开", async () => {
    vi.mocked(resolveOpenPath).mockResolvedValue({
      kind: "standaloneFile",
      path: "C:\\notes\\a.md",
    });
    render(<App />);

    await waitFor(() => expect(harness.state.dragDropHandler).not.toBeNull());
    await act(async () => {
      harness.state.dragDropHandler?.({
        payload: { type: "drop", paths: ["C:\\notes\\a.md"], position: { x: 0, y: 0 } },
      });
    });

    await waitFor(() =>
      expect(harness.workspaceState.openFileSession).toHaveBeenCalledWith(
        "C:\\notes\\a.md",
      ),
    );
  });

  it("多个路径只处理首个受支持者并提示其余被忽略", async () => {
    vi.mocked(resolveOpenPath).mockResolvedValue({
      kind: "directory",
      path: "D:\\one",
    });
    render(<App />);

    await triggerOpenRequest(["D:\\one", "D:\\two"]);

    expect(
      await screen.findByText("一次只能打开一个文件或文件夹，其余已忽略"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(harness.workspaceState.openWorkspace).toHaveBeenCalledWith("D:\\one"),
    );
    expect(resolveOpenPath).toHaveBeenCalledTimes(1);
    expect(resolveOpenPath).toHaveBeenCalledWith("D:\\one");
  });

  it("首个路径不受支持时处理后续受支持路径并提示其余被忽略", async () => {
    vi.mocked(resolveOpenPath).mockImplementation(async (path) => {
      if (path === "D:\\notes.txt") {
        throw Object.assign(new Error("unsupported"), {
          code: "UNSUPPORTED_MEDIA_TYPE",
        });
      }
      return { kind: "directory", path };
    });
    render(<App />);

    await triggerOpenRequest(["D:\\notes.txt", "D:\\one", "D:\\two"]);

    expect(
      await screen.findByText("一次只能打开一个文件或文件夹，其余已忽略"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(harness.workspaceState.openWorkspace).toHaveBeenCalledWith("D:\\one"),
    );
    expect(resolveOpenPath).toHaveBeenCalledTimes(2);
    expect(resolveOpenPath).toHaveBeenNthCalledWith(1, "D:\\notes.txt");
    expect(resolveOpenPath).toHaveBeenNthCalledWith(2, "D:\\one");
  });

  it("单个不受支持路径给出错误提示且不切换会话", async () => {
    vi.mocked(resolveOpenPath).mockRejectedValue({
      code: "NOT_FOUND",
      message: "路径不存在",
    });
    render(<App />);

    await triggerOpenRequest(["D:\\gone.md"]);

    expect(
      await screen.findByText("文件或目录不存在，可能已被移动或删除。"),
    ).toBeInTheDocument();
    expect(harness.workspaceState.openWorkspace).not.toHaveBeenCalled();
    expect(harness.workspaceState.openFileSession).not.toHaveBeenCalled();
  });

  it("有未保存修改时先确认,取消则请求不再执行", async () => {
    harness.documentState.isDirty = true;
    vi.mocked(resolveOpenPath).mockResolvedValue({
      kind: "directory",
      path: "D:\\new",
    });
    render(<App />);

    await triggerOpenRequest(["D:\\new"]);

    expect(await screen.findByText("未保存的修改")).toBeInTheDocument();
    expect(harness.workspaceState.openWorkspace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() =>
      expect(screen.queryByText("未保存的修改")).not.toBeInTheDocument(),
    );
    expect(harness.workspaceState.openWorkspace).not.toHaveBeenCalled();
  });

  it("确认期间的新请求取代旧的待执行打开", async () => {
    harness.documentState.isDirty = true;
    vi.mocked(resolveOpenPath).mockImplementation(async (path) => ({
      kind: "directory",
      path,
    }));
    render(<App />);

    await triggerOpenRequest(["D:\\a"]);
    expect(await screen.findByText("未保存的修改")).toBeInTheDocument();

    await triggerOpenRequest(["D:\\b"]);
    // b 在确认期间排队,不立即解析或执行。
    expect(resolveOpenPath).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "放弃修改" }));

    await waitFor(() =>
      expect(harness.workspaceState.openWorkspace).toHaveBeenCalledTimes(1),
    );
    expect(harness.workspaceState.openWorkspace).toHaveBeenCalledWith("D:\\b");
  });

  it("当前工作区内的文件原地打开,不切换工作区", async () => {
    harness.workspaceState.workspace = WORKSPACE;
    vi.mocked(resolveOpenPath).mockResolvedValue({
      kind: "workspaceFile",
      rootPath: "D:\\ws",
      displayPath: "D:\\ws",
      relativePath: "docs/a.md",
      current: true,
    });
    render(<App />);

    await triggerOpenRequest(["D:\\ws\\docs\\a.md"]);

    await waitFor(() =>
      expect(harness.documentState.openFile).toHaveBeenCalledWith("D:\\ws/docs/a.md"),
    );
    expect(harness.workspaceState.openWorkspace).not.toHaveBeenCalled();
  });

  it("其他工作区内的文件切换工作区并指定待打开文件", async () => {
    vi.mocked(resolveOpenPath).mockResolvedValue({
      kind: "workspaceFile",
      rootPath: "D:\\ws",
      displayPath: "D:\\ws",
      relativePath: "docs/a.md",
      current: false,
    });
    render(<App />);

    await triggerOpenRequest(["D:\\ws\\docs\\a.md"]);

    await waitFor(() =>
      expect(harness.workspaceState.openWorkspace).toHaveBeenCalledWith("D:\\ws", {
        openFile: "docs/a.md",
      }),
    );
  });

  it("Ctrl+O 唤起文件选择对话框", async () => {
    render(<App />);
    await waitFor(() => expect(harness.state.openRequestHandler).not.toBeNull());

    fireEvent.keyDown(window, { key: "o", ctrlKey: true });

    await waitFor(() =>
      expect(harness.workspaceState.openFileDialog).toHaveBeenCalledTimes(1),
    );
  });

  it("单文件会话提供打开所在文件夹并隐藏刷新", async () => {
    harness.workspaceState.workspace = {
      rootPath: "C:\\notes",
      displayPath: "C:\\notes",
      openedAt: 2,
      status: "ready",
      kind: "local",
      mode: "singleFile",
      singleFile: "a.md",
    };
    harness.workspaceState.entries = [
      { id: "a.md", parentId: null, kind: "file", name: "a.md", relativePath: "a.md" },
    ];
    harness.workspaceState.fileCount = 1;
    render(<App />);

    const escalate = await screen.findByRole("button", {
      name: "打开所在文件夹",
    });
    expect(screen.queryByRole("button", { name: "刷新" })).not.toBeInTheDocument();

    fireEvent.click(escalate);
    await waitFor(() =>
      expect(harness.workspaceState.openWorkspace).toHaveBeenCalledWith("C:\\notes"),
    );
  });
});
