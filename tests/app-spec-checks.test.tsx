import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent, TreeEntry, WorkspaceInfo } from "../src/types/ipc";

const harness = vi.hoisted(() => {
  const workspaceInfo: WorkspaceInfo = {
    rootPath: "D:\\ws",
    displayPath: "D:\\ws",
    openedAt: 1,
    status: "ready",
    kind: "local",
    mode: "folder",
    singleFile: null,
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
    save: vi.fn(async () => false),
    exitEdit: vi.fn(async () => {}),
    reloadFromDisk: vi.fn(async () => false),
    dismissConflict: vi.fn(),
    close: vi.fn(async () => {}),
    clearError: vi.fn(),
  };

  const workspaceState = {
    workspace: workspaceInfo as WorkspaceInfo | null,
    entries: [] as TreeEntry[],
    isScanning: false,
    scanFinished: true,
    progress: { directoriesScanned: 1, filesFound: 1 },
    warnings: [],
    error: null,
    fileCount: 1,
    recent: [],
    restoredReading: null,
    openFolderDialog: vi.fn(async () => null),
    openFileDialog: vi.fn(async () => null),
    openWorkspace: vi.fn(async () => true),
    openFileSession: vi.fn(async () => true),
    openRemoteWorkspace: vi.fn(async () => {}),
    refreshRegistry: vi.fn(async () => {}),
    removeRecent: vi.fn(async () => {}),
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

  const appearanceState = {
    notice: null,
    clearNotice: vi.fn(),
  };

  return { workspaceInfo, documentState, workspaceState, findState, appearanceState };
});

vi.mock("../src/api/commands", () => ({
  acknowledgeCloseRequest: vi.fn(),
  takeOpenRequests: vi.fn(),
  resolveOpenPath: vi.fn(),
  openFile: vi.fn(),
  openWorkspace: vi.fn(),
  openRemoteWorkspace: vi.fn(),
  workspaceRegistry: vi.fn(),
  workspaceRegistryRemove: vi.fn(),
  workspaceRegistryMarkUnavailable: vi.fn(),
  connectionsList: vi.fn(),
  connectionCreate: vi.fn(),
  connectionUpdate: vi.fn(),
  connectionDelete: vi.fn(),
  connectionSetCredential: vi.fn(),
  connectionProbe: vi.fn(),
  connectionProbeInput: vi.fn(),
  connectionTrustHost: vi.fn(),
  workspaceDataGet: vi.fn(),
  workspaceDataSet: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
  readDocument: vi.fn(),
  renderMarkdown: vi.fn(),
  renderMarkdownInline: vi.fn(),
  readImage: vi.fn(),
  translationLookup: vi.fn(),
  translationTranslate: vi.fn(),
  beginEdit: vi.fn(),
  saveDocument: vi.fn(),
  endEdit: vi.fn(),
  listSystemFonts: vi.fn(),
  aiCatalog: vi.fn(),
  aiCatalogRefresh: vi.fn(),
  aiEndpointGet: vi.fn(),
  aiEndpointConfirm: vi.fn(),
  aiConfigGet: vi.fn(),
  aiConfigSet: vi.fn(),
  aiKeySet: vi.fn(),
  aiKeyClear: vi.fn(),
  aiModelTest: vi.fn(),
  aiChatAsk: vi.fn(),
  updateStatus: vi.fn(),
  updateCheck: vi.fn(),
  updateInstall: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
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

import * as commands from "../src/api/commands";
import { App } from "../src/App";

const TASKS_PATH = "openspec/changes/add-search/tasks.md";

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
    hash: "hash-1",
    eol: "lf",
    hadBom: false,
    sizeBytes: content.length,
    modifiedAt: 0,
    kind: "markdown",
    remoteSignature: null,
  };
}

async function openChecksDialog() {
  const user = userEvent.setup();
  const view = render(<App />);
  await user.click(screen.getByRole("button", { name: "规格检查" }));
  const dialog = await screen.findByRole("dialog", { name: "规格检查" });
  return { user, dialog, rerender: view.rerender };
}

beforeEach(() => {
  vi.clearAllMocks();
  harness.documentState.isDirty = false;
  harness.documentState.openFile.mockResolvedValue(null);
  harness.workspaceState.workspace = harness.workspaceInfo;
  harness.workspaceState.entries = [file(TASKS_PATH)];
  harness.workspaceState.scanFinished = true;
  harness.workspaceState.isScanning = false;
  harness.workspaceState.fileCount = 1;
  vi.mocked(commands.readDocument).mockImplementation(async (path) =>
    doc(path, "- [ ] search work\n"),
  );
});

describe("App spec checks entry", () => {
  it("opens the dialog from the toolbar and navigates to a finding file", async () => {
    const { user, dialog } = await openChecksDialog();

    await waitFor(() => expect(within(dialog).getByText("SL001")).toBeInTheDocument());
    expect(commands.readDocument).toHaveBeenCalledWith(`D:\\ws/${TASKS_PATH}`);

    await user.click(within(dialog).getByRole("button", { name: /SL001/ }));

    expect(harness.documentState.openFile).toHaveBeenCalledWith(`D:\\ws/${TASKS_PATH}`);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "规格检查" })).toBeNull(),
    );
  });

  it("uses the unsaved-changes guard before navigating", async () => {
    harness.documentState.isDirty = true;
    const { user, dialog } = await openChecksDialog();
    await waitFor(() => expect(within(dialog).getByText("SL001")).toBeInTheDocument());

    await user.click(within(dialog).getByRole("button", { name: /SL001/ }));

    const confirm = await screen.findByRole("alertdialog", {
      name: "未保存的修改",
    });
    expect(harness.documentState.openFile).not.toHaveBeenCalled();

    await user.click(within(confirm).getByRole("button", { name: "放弃修改" }));
    await waitFor(() =>
      expect(harness.documentState.openFile).toHaveBeenCalledWith(
        `D:\\ws/${TASKS_PATH}`,
      ),
    );
  });

  it("shows the no-workspace state when nothing is open", async () => {
    harness.workspaceState.workspace = null;
    harness.workspaceState.entries = [];
    harness.workspaceState.scanFinished = false;
    harness.workspaceState.fileCount = 0;
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "规格检查" }));
    const dialog = await screen.findByRole("dialog", { name: "规格检查" });
    expect(
      within(dialog).getByRole("heading", { name: "尚未打开工作区" }),
    ).toBeInTheDocument();
    expect(commands.readDocument).not.toHaveBeenCalled();
  });

  it("waits until scanning finishes before reading OpenSpec files", async () => {
    harness.workspaceState.scanFinished = false;
    harness.workspaceState.isScanning = true;
    const { dialog, rerender } = await openChecksDialog();

    expect(
      within(dialog).getByRole("heading", { name: "正在检查…" }),
    ).toBeInTheDocument();
    expect(commands.readDocument).not.toHaveBeenCalled();

    await act(async () => {
      harness.workspaceState.isScanning = false;
      harness.workspaceState.scanFinished = true;
      rerender(<App />);
    });

    await waitFor(() => expect(within(dialog).getByText("SL001")).toBeInTheDocument());
    expect(commands.readDocument).toHaveBeenCalledWith(`D:\\ws/${TASKS_PATH}`);
  });
});
