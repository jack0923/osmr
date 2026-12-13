import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The close flow lives in App.tsx: every native close request must be
// acknowledged immediately (Rust watchdog) and, when the document is dirty,
// the window must be restored and focused before the confirmation is shown.
const harness = vi.hoisted(() => {
  const listeners: Array<(event: { preventDefault: () => void }) => void> = [];
  const windowCalls = {
    listeners,
    onCloseRequested: vi.fn(
      async (handler: (event: { preventDefault: () => void }) => void) => {
        listeners.push(handler);
        return () => {};
      },
    ),
    destroy: vi.fn(async () => {}),
    unminimize: vi.fn(async () => {}),
    setFocus: vi.fn(async () => {}),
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
    isDirty: true,
    previewDegraded: false,
    openFile: vi.fn(),
    enterEdit: vi.fn(),
    changeText: vi.fn(),
    save: vi.fn(),
    exitEdit: vi.fn(),
    reloadFromDisk: vi.fn(),
    dismissConflict: vi.fn(),
    close: vi.fn(),
    clearError: vi.fn(),
  };

  const workspaceState = {
    workspace: null,
    entries: [],
    isScanning: false,
    scanFinished: false,
    progress: { directoriesScanned: 0, filesFound: 0 },
    warnings: [],
    error: null,
    fileCount: 0,
    recent: [],
    openFolderDialog: vi.fn(),
    openWorkspace: vi.fn(),
    removeRecent: vi.fn(),
    refresh: vi.fn(),
    cancel: vi.fn(),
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

  return { windowCalls, documentState, workspaceState, findState, appearanceState };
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
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: harness.windowCalls.onCloseRequested,
    destroy: harness.windowCalls.destroy,
    unminimize: harness.windowCalls.unminimize,
    setFocus: harness.windowCalls.setFocus,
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

import { acknowledgeCloseRequest } from "../src/api/commands";
import { App } from "../src/App";

async function triggerClose() {
  render(<App />);
  await waitFor(() => expect(harness.windowCalls.onCloseRequested).toHaveBeenCalled());
  const handler = harness.windowCalls.listeners[0];
  const event = { preventDefault: vi.fn() };
  await act(async () => {
    handler(event);
  });
  return event;
}

beforeEach(() => {
  vi.clearAllMocks();
  harness.windowCalls.listeners.length = 0;
  harness.documentState.isDirty = true;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("close request handling", () => {
  it("acknowledges, restores and focuses before prompting for a dirty document", async () => {
    const event = await triggerClose();

    expect(acknowledgeCloseRequest).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(harness.windowCalls.unminimize).toHaveBeenCalledTimes(1);
    expect(harness.windowCalls.setFocus).toHaveBeenCalledTimes(1);
    expect(screen.getByText("未保存的修改")).toBeInTheDocument();
  });

  it("acknowledges a clean document without prompting or restoring", async () => {
    harness.documentState.isDirty = false;

    const event = await triggerClose();

    expect(acknowledgeCloseRequest).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(harness.windowCalls.unminimize).not.toHaveBeenCalled();
    expect(harness.windowCalls.setFocus).not.toHaveBeenCalled();
    expect(screen.queryByText("未保存的修改")).not.toBeInTheDocument();
  });
});
