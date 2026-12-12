import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";
import { dismissToast } from "../src/lib/toast";
import { ToastHost } from "../src/components/ToastHost";

vi.mock("../src/api/commands", () => ({
  readImage: vi.fn(),
}));

const editorActionsMock = vi.hoisted(() => ({
  hasSelection: vi.fn(() => false),
  copy: vi.fn(async () => true),
  cut: vi.fn(async () => true),
  paste: vi.fn(async () => true),
  selectAll: vi.fn(),
  focus: vi.fn(),
}));

vi.mock("../src/components/MarkdownEditor", async () => {
  const { useEffect } = await import("react");
  return {
    MarkdownEditor: ({
      onActionsReady,
    }: {
      onActionsReady?: (actions: unknown) => void;
    }) => {
      useEffect(() => {
        onActionsReady?.(editorActionsMock);
        return () => onActionsReady?.(null);
      }, [onActionsReady]);
      return <div data-testid="editor-host" />;
    },
  };
});

import { DocumentView } from "../src/components/DocumentView";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

const DOC: DocumentContent = {
  path: "D:\\ws\\doc.md",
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

const noop = () => {};

function renderDocument(mode: "readonly" | "editing") {
  return render(
    <ReadingWidthProvider>
      <ToastHost />
      <DocumentView
        document={DOC}
        mode={mode}
        html="<h1>hi</h1>"
        editorText={DOC.content}
        isDirty={false}
        isSaving={false}
        conflict={null}
        previewDegraded={false}
        findQuery=""
        findActiveIndex={-1}
        onFindResults={noop}
        onEdit={noop}
        onExitEdit={noop}
        onSave={noop}
        onEditorChange={noop}
        onReloadConflict={noop}
        onDismissConflict={noop}
        onOpenExternal={noop}
      />
    </ReadingWidthProvider>,
  );
}

function mockClipboard(handlers: {
  writeText?: ReturnType<typeof vi.fn>;
  readText?: ReturnType<typeof vi.fn>;
}) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: handlers,
  });
}

function selectArticleText(article: Element) {
  const selection = window.getSelection();
  if (!selection) throw new Error("no selection");
  const range = document.createRange();
  range.selectNodeContents(article);
  selection.removeAllRanges();
  selection.addRange(range);
}

beforeEach(() => {
  dismissToast();
  vi.clearAllMocks();
  editorActionsMock.hasSelection.mockReturnValue(false);
  window.getSelection()?.removeAllRanges();
});

describe("reading context menu", () => {
  it("shows only 复制 and 全选 in reading mode", async () => {
    renderDocument("readonly");
    fireEvent.contextMenu(
      screen.getByRole("article", { name: "文档内容：doc.md" }),
    );

    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(
      screen.getByRole("menuitem", { name: "复制" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "全选" }),
    ).toBeInTheDocument();
  });

  it("disables 复制 without a selection and copies the selection when present", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard({ writeText });
    renderDocument("readonly");
    const article = screen.getByRole("article", { name: "文档内容：doc.md" });

    fireEvent.contextMenu(article);
    expect(await screen.findByRole("menuitem", { name: "复制" })).toHaveAttribute(
      "data-disabled",
    );
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("menu")).not.toBeInTheDocument(),
    );

    selectArticleText(article);
    fireEvent.contextMenu(article);
    const copyItem = await screen.findByRole("menuitem", { name: "复制" });
    expect(copyItem).not.toHaveAttribute("data-disabled");
    fireEvent.click(copyItem);

    expect(writeText).toHaveBeenCalledWith("hi");
    expect(await screen.findByText("已复制")).toBeInTheDocument();
  });

  it("selects all reading content", async () => {
    renderDocument("readonly");
    const article = screen.getByRole("article", { name: "文档内容：doc.md" });

    fireEvent.contextMenu(article);
    fireEvent.click(await screen.findByRole("menuitem", { name: "全选" }));

    expect(window.getSelection()?.toString()).toContain("hi");
  });
});

describe("editor context menu", () => {
  it("shows 剪切/复制/粘贴/全选 with disabled clipboard items without selection", async () => {
    renderDocument("editing");
    fireEvent.contextMenu(screen.getByTestId("editor-host"));

    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem")).toHaveLength(4);
    expect(
      screen.getByRole("menuitem", { name: "剪切" }),
    ).toHaveAttribute("data-disabled");
    expect(
      screen.getByRole("menuitem", { name: "复制" }),
    ).toHaveAttribute("data-disabled");
    expect(screen.getByRole("menuitem", { name: "粘贴" })).not.toHaveAttribute(
      "data-disabled",
    );
    expect(screen.getByRole("menuitem", { name: "全选" })).not.toHaveAttribute(
      "data-disabled",
    );
  });

  it("runs editor actions with the selection and reports cut feedback", async () => {
    editorActionsMock.hasSelection.mockReturnValue(true);
    renderDocument("editing");
    fireEvent.contextMenu(screen.getByTestId("editor-host"));

    fireEvent.click(await screen.findByRole("menuitem", { name: "剪切" }));
    await waitFor(() => expect(editorActionsMock.cut).toHaveBeenCalled());
    expect(await screen.findByText("已剪切")).toBeInTheDocument();
  });

  it("runs paste and select all through the editor actions", async () => {
    renderDocument("editing");
    fireEvent.contextMenu(screen.getByTestId("editor-host"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "粘贴" }));
    await waitFor(() => expect(editorActionsMock.paste).toHaveBeenCalled());

    fireEvent.contextMenu(screen.getByTestId("editor-host"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "全选" }));
    await waitFor(() => expect(editorActionsMock.selectAll).toHaveBeenCalled());
  });
});