import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanEventHandlers, WatchEventHandlers } from "../src/api/events";
import type { DocumentContent, TreeEntry, WorkspaceInfo } from "../src/types/ipc";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
  workspaceRegistry: vi.fn(),
  workspaceRegistryRemove: vi.fn(),
  workspaceDataGet: vi.fn(),
  workspaceDataSet: vi.fn(),
  readDocument: vi.fn(),
  renderMarkdown: vi.fn(),
  readImage: vi.fn(),
  beginEdit: vi.fn(),
  saveDocument: vi.fn(),
  endEdit: vi.fn(),
  listSystemFonts: vi.fn(),
  acknowledgeCloseRequest: vi.fn(),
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

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => null,
}));

import * as commands from "../src/api/commands";
import { App } from "../src/App";
import { AppearanceProvider } from "../src/features/settings/useAppearance";

const WORKSPACE: WorkspaceInfo = {
  rootPath: "D:\\ws",
  displayPath: "D:\\ws",
  openedAt: 1,
  status: "idle",
  kind: "local",
};

const DOC: DocumentContent = {
  path: "D:\\ws/doc.md",
  relativePath: "doc.md",
  content: "# hi",
  hash: "hash-1",
  eol: "lf",
  hadBom: false,
  sizeBytes: 4,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};

const FILE_ENTRY: TreeEntry = {
  id: "doc.md",
  parentId: null,
  kind: "file",
  name: "doc.md",
  relativePath: "doc.md",
};

function renderApp() {
  return render(
    <AppearanceProvider>
      <App />
    </AppearanceProvider>,
  );
}

async function settleScan() {
  await waitFor(() => expect(events.scan).not.toBeNull());
  act(() => {
    events.scan!.onBatch?.({
      scanId: "s1",
      entries: [FILE_ENTRY],
      directoriesScanned: 1,
      filesFound: 1,
    });
    events.scan!.onFinished?.({
      scanId: "s1",
      directoriesScanned: 1,
      filesFound: 1,
      warningCount: 0,
      elapsedMs: 1,
    });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  events.scan = null;
  events.watch = null;
  vi.mocked(commands.openWorkspace).mockResolvedValue(WORKSPACE);
  vi.mocked(commands.scanWorkspace).mockResolvedValue({ scanId: "s1" });
  vi.mocked(commands.cancelScan).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceRegistryRemove).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceDataSet).mockResolvedValue(undefined);
  vi.mocked(commands.readDocument).mockResolvedValue(DOC);
  vi.mocked(commands.renderMarkdown).mockResolvedValue({ html: "<h1>hi</h1>" });
});

describe("启动恢复连带的最后文档", () => {
  it("恢复工作区后自动打开最后文档并幂等合并记录", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockResolvedValue({
      version: 1,
      relativePaths: ["other.md", "doc.md"],
    });

    renderApp();

    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/doc.md"),
    );
    expect(await screen.findByText("只读")).toBeInTheDocument();
    expect(commands.workspaceDataSet).toHaveBeenCalledWith("last-document", {
      version: 1,
      relativePaths: ["other.md", "doc.md"],
    });
  });

  it("最后文档已不在时安静回到待选页且不写记录", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockResolvedValue({
      version: 1,
      relativePaths: ["gone.md"],
    });
    vi.mocked(commands.readDocument).mockRejectedValue({
      code: "NOT_FOUND",
      message: "文件不存在",
    });

    renderApp();

    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/gone.md"),
    );
    await settleScan();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("从左侧选择一个 Markdown 文件")).toBeInTheDocument();
    expect(commands.workspaceDataSet).not.toHaveBeenCalled();
  });
});