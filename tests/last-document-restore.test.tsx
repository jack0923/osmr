import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ScanEventHandlers, WatchEventHandlers } from "../src/api/events";
import type {
  DocumentContent,
  TreeEntry,
  WorkspaceInfo,
} from "../src/types/ipc";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  openFile: vi.fn(),
  resolveOpenPath: vi.fn(),
  takeOpenRequests: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
  workspaceRegistry: vi.fn(),
  workspaceRegistryRemove: vi.fn(),
  workspaceRegistryMarkUnavailable: vi.fn(),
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
  connectionsList: vi.fn(),
  connectionProbe: vi.fn(),
  connectionProbeInput: vi.fn(),
  connectionTrustHost: vi.fn(),
  connectionCreate: vi.fn(),
  connectionUpdate: vi.fn(),
  connectionDelete: vi.fn(),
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
  subscribeRemoteOpenStages: vi.fn(async () => () => {}),
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => null,
}));

import * as commands from "../src/api/commands";
import { App } from "../src/App";
import { AppearanceProvider } from "../src/features/settings/useAppearance";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

const WORKSPACE_A: WorkspaceInfo = {
  rootPath: "D:\\ws",
  displayPath: "D:\\ws",
  openedAt: 1,
  status: "idle",
  kind: "local",
};

const WORKSPACE_B: WorkspaceInfo = {
  rootPath: "D:\\second",
  displayPath: "D:\\second",
  openedAt: 2,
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

const DOC_B: DocumentContent = {
  path: "D:\\second/second.md",
  relativePath: "second.md",
  content: "# second",
  hash: "hash-2",
  eol: "lf",
  hadBom: false,
  sizeBytes: 9,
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

function sessionFor(
  relativePath: string,
  contentHash: string,
  scrollTop = 0,
  selection: { anchor: number; focus: number } | null = null,
) {
  return {
    version: 1,
    documents: [{ relativePath, contentHash, scrollTop, selection }],
    activeIndex: 0,
  };
}

function renderApp() {
  return render(
    <AppearanceProvider>
      <ReadingWidthProvider>
        <App />
      </ReadingWidthProvider>
    </AppearanceProvider>,
  );
}

async function settleScan() {
  await waitFor(() => expect(events.scan).not.toBeNull());
  const scanId = lastScanId;
  act(() => {
    events.scan!.onBatch?.({
      scanId,
      entries: [FILE_ENTRY],
      directoriesScanned: 1,
      filesFound: 1,
    });
    events.scan!.onFinished?.({
      scanId,
      directoriesScanned: 1,
      filesFound: 1,
      warningCount: 0,
      elapsedMs: 1,
    });
  });
}

let scanSequence = 0;
let lastScanId = "s1";
let currentRoot = WORKSPACE_A.rootPath;
let scrollHeight = 0;
let clientHeight = 0;
const scrollTops = new WeakMap<Element, number>();
const savedDescriptors: Record<string, PropertyDescriptor | undefined> = {};

beforeAll(() => {
  for (const key of ["scrollTop", "scrollHeight", "clientHeight"]) {
    savedDescriptors[key] = Object.getOwnPropertyDescriptor(Element.prototype, key);
  }
  Object.defineProperty(Element.prototype, "scrollHeight", {
    configurable: true,
    get() {
      return scrollHeight;
    },
  });
  Object.defineProperty(Element.prototype, "clientHeight", {
    configurable: true,
    get() {
      return clientHeight;
    },
  });
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get() {
      return scrollTops.get(this) ?? 0;
    },
    set(value: number) {
      scrollTops.set(this, value);
    },
  });
});

afterAll(() => {
  for (const [key, descriptor] of Object.entries(savedDescriptors)) {
    if (descriptor) Object.defineProperty(Element.prototype, key, descriptor);
    else delete (Element.prototype as unknown as Record<string, unknown>)[key];
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  events.scan = null;
  events.watch = null;
  currentRoot = WORKSPACE_A.rootPath;
  scanSequence = 0;
  lastScanId = "s1";
  scrollHeight = 1000;
  clientHeight = 400;
  window.getSelection()?.removeAllRanges();
  vi.mocked(commands.openWorkspace).mockImplementation(async (path) => {
    currentRoot = path;
    return path === WORKSPACE_B.rootPath ? WORKSPACE_B : { ...WORKSPACE_A, rootPath: path, displayPath: path };
  });
  vi.mocked(commands.scanWorkspace).mockImplementation(async () => {
    scanSequence += 1;
    lastScanId = `s${scanSequence}`;
    return { scanId: lastScanId };
  });
  vi.mocked(commands.cancelScan).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceRegistryRemove).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceRegistryMarkUnavailable).mockResolvedValue(undefined);
  vi.mocked(commands.workspaceDataGet).mockResolvedValue(null);
  vi.mocked(commands.workspaceDataSet).mockResolvedValue(undefined);
  vi.mocked(commands.takeOpenRequests).mockResolvedValue([]);
  vi.mocked(commands.readDocument).mockImplementation(async (path) =>
    path.endsWith("second.md") ? DOC_B : DOC,
  );
  vi.mocked(commands.renderMarkdown).mockResolvedValue({ html: "<h1>hi</h1>" });
  vi.mocked(commands.connectionsList).mockResolvedValue([]);
});

describe("工作现场恢复", () => {
  it("无现场时回退最后文档并幂等合并记录", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "last-document"
        ? { version: 1, relativePaths: ["other.md", "doc.md"] }
        : null,
    );

    renderApp();

    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/doc.md"),
    );
    expect(await screen.findByText("只读")).toBeInTheDocument();
    expect(commands.workspaceDataGet).toHaveBeenCalledWith("reading-session");
    expect(commands.workspaceDataSet).toHaveBeenCalledWith("last-document", {
      version: 1,
      relativePaths: ["other.md", "doc.md"],
    });
    expect(commands.workspaceDataSet).toHaveBeenCalledWith(
      "reading-session",
      sessionFor("doc.md", "hash-1"),
    );
  });

  it("最后文档已不在时安静回到待选页且不写记录", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "last-document"
        ? { version: 1, relativePaths: ["gone.md"] }
        : null,
    );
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

  it("现场快照恢复文档、滚动与选区并回写应用后的状态", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session"
        ? sessionFor("doc.md", "hash-1", 300, { anchor: 0, focus: 2 })
        : null,
    );

    renderApp();

    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/doc.md"),
    );
    expect(await screen.findByText("只读")).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: "文档内容：doc.md" }).scrollTop,
    ).toBe(300);
    await waitFor(() =>
      expect(commands.workspaceDataSet).toHaveBeenCalledWith(
        "reading-session",
        sessionFor("doc.md", "hash-1", 300, { anchor: 0, focus: 2 }),
      ),
    );
    // 恢复期间不写 0 位置:应用后只回写一次应用后的现场。
    const writes = vi
      .mocked(commands.workspaceDataSet)
      .mock.calls.filter(([namespace]) => namespace === "reading-session");
    expect(writes).toHaveLength(1);
  });

  it("从最近列表手动打开工作区同样衔接现场", async () => {
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
        { key: "k2", displayPath: "D:\\second", lastOpenedAt: 2, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) => {
      if (namespace !== "reading-session") return null;
      return currentRoot === WORKSPACE_B.rootPath
        ? sessionFor("second.md", "hash-2")
        : sessionFor("doc.md", "hash-1");
    });

    renderApp();
    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/doc.md"),
    );

    fireEvent.click(screen.getByRole("button", { name: "打开工作区" }));
    fireEvent.click(await screen.findByText("D:\\second"));

    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\second/second.md"),
    );
    expect(
      await screen.findByRole("heading", { name: "second.md" }),
    ).toBeInTheDocument();
  });

  it("切换工作区前先落盘离开时的现场", async () => {
    const order: string[] = [];
    vi.mocked(commands.workspaceDataSet).mockImplementation(
      async (namespace, value) => {
        const snapshot = value as { documents?: { scrollTop?: number }[] };
        if (
          namespace === "reading-session" &&
          snapshot.documents?.[0]?.scrollTop === 250
        ) {
          order.push("write-position");
        }
      },
    );
    vi.mocked(commands.openWorkspace).mockImplementation(async (path) => {
      order.push(`open:${path}`);
      currentRoot = path;
      return path === WORKSPACE_B.rootPath ? WORKSPACE_B : WORKSPACE_A;
    });
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
        { key: "k2", displayPath: "D:\\second", lastOpenedAt: 2, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) =>
      namespace === "reading-session" ? sessionFor("doc.md", "hash-1") : null,
    );

    renderApp();
    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/doc.md"),
    );
    expect(await screen.findByText("只读")).toBeInTheDocument();

    screen.getByRole("article", { name: "文档内容：doc.md" }).scrollTop = 250;
    order.length = 0;

    fireEvent.click(screen.getByRole("button", { name: "打开工作区" }));
    fireEvent.click(await screen.findByText("D:\\second"));

    await waitFor(() => expect(order).toContain("open:D:\\second"));
    expect(order.indexOf("write-position")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("write-position")).toBeLessThan(
      order.indexOf("open:D:\\second"),
    );
  });

  it("现场写入失败时切换照常完成且不显示错误", async () => {
    vi.mocked(commands.workspaceDataSet).mockRejectedValue(new Error("store down"));
    vi.mocked(commands.workspaceRegistry).mockResolvedValue({
      entries: [
        { key: "k1", displayPath: "D:\\ws", lastOpenedAt: 1, available: true },
        { key: "k2", displayPath: "D:\\second", lastOpenedAt: 2, available: true },
      ],
    });
    vi.mocked(commands.workspaceDataGet).mockImplementation(async (namespace) => {
      if (namespace !== "reading-session") return null;
      return currentRoot === WORKSPACE_A.rootPath
        ? sessionFor("doc.md", "hash-1")
        : null;
    });

    renderApp();
    await waitFor(() =>
      expect(commands.readDocument).toHaveBeenCalledWith("D:\\ws/doc.md"),
    );

    fireEvent.click(screen.getByRole("button", { name: "打开工作区" }));
    fireEvent.click(await screen.findByText("D:\\second"));

    await waitFor(() =>
      expect(commands.openWorkspace).toHaveBeenCalledWith("D:\\second"),
    );
    await waitFor(() => expect(commands.scanWorkspace).toHaveBeenCalledTimes(2));
    await settleScan();
    expect(
      await screen.findByText("从左侧选择一个 Markdown 文件"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});