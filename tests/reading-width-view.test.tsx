import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({ readImage: vi.fn() }));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="editor-host" />,
}));

import { DocumentView } from "../src/components/DocumentView";
import { READING_WIDTH_STORAGE_KEY } from "../src/features/settings/readingWidth";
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

const YAML_DOC: DocumentContent = {
  ...DOC,
  path: "D:\\ws\\config.yaml",
  relativePath: "config.yaml",
  content: "name: osmr",
  hash: "hash-2",
  kind: "yaml",
};

const noop = () => {};

type Props = ComponentProps<typeof DocumentView>;

function baseProps(overrides: Partial<Props> = {}): Props {
  return {
    document: DOC,
    mode: "readonly",
    html: "<p>First block</p><p>Second block</p>",
    editorText: DOC.content,
    isDirty: false,
    isSaving: false,
    conflict: null,
    previewDegraded: false,
    findQuery: "",
    findActiveIndex: -1,
    onFindResults: noop,
    onEdit: noop,
    onExitEdit: noop,
    onSave: noop,
    onEditorChange: noop,
    onReloadConflict: noop,
    onDismissConflict: noop,
    onOpenExternal: noop,
    ...overrides,
  };
}

function renderView(overrides: Partial<Props> = {}) {
  return render(
    <ReadingWidthProvider>
      <DocumentView {...baseProps(overrides)} />
    </ReadingWidthProvider>,
  );
}

function viewRoot(): HTMLElement {
  const element = document.querySelector(".document-view");
  if (!(element instanceof HTMLElement)) {
    throw new Error("document-view not found");
  }
  return element;
}

function article(): HTMLElement {
  return screen.getByRole("article", { name: "文档内容：doc.md" });
}

function rect(top: number, bottom: number): DOMRect {
  return {
    x: 0,
    y: top,
    width: 800,
    height: bottom - top,
    top,
    bottom,
    left: 0,
    right: 800,
    toJSON: () => ({}),
  } as DOMRect;
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("reading width in the document view", () => {
  it("shows the three presets in Markdown read-only mode", () => {
    renderView();

    const group = screen.getByRole("group", { name: "阅读宽度" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "舒适" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(viewRoot()).toHaveAttribute("data-reading-width", "comfortable");
  });

  it("hides the presets for YAML documents", () => {
    renderView({ document: YAML_DOC });

    expect(screen.queryByRole("group", { name: "阅读宽度" })).not.toBeInTheDocument();
    expect(viewRoot()).toHaveAttribute("data-reading-width", "comfortable");
  });

  it("hides the presets while editing", () => {
    renderView({ mode: "editing" });

    expect(screen.queryByRole("group", { name: "阅读宽度" })).not.toBeInTheDocument();
  });

  it("applies a stored preset and persists a new choice", async () => {
    window.localStorage.setItem(
      READING_WIDTH_STORAGE_KEY,
      JSON.stringify({ version: 1, width: "full" }),
    );
    const user = userEvent.setup();
    renderView();

    expect(viewRoot()).toHaveAttribute("data-reading-width", "full");
    expect(screen.getByRole("button", { name: "全宽" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "较宽" }));

    expect(viewRoot()).toHaveAttribute("data-reading-width", "wide");
    expect(
      JSON.parse(window.localStorage.getItem(READING_WIDTH_STORAGE_KEY) ?? "{}"),
    ).toEqual({ version: 1, width: "wide" });
  });

  it("does not rewrite the preference when the active preset is clicked", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "舒适" }));

    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("reading width anchor", () => {
  it("keeps the first visible block at the same offset after reflow", async () => {
    const user = userEvent.setup();
    renderView();

    const container = article();
    let scrollTop = 0;
    Object.defineProperty(container, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    container.getBoundingClientRect = () => rect(100, 600);

    const [first, second] = Array.from(container.children);
    const shift = () =>
      screen.getByRole("button", { name: "较宽" }).getAttribute("aria-pressed") ===
      "true"
        ? 20
        : 0;
    first.getBoundingClientRect = () => rect(100 + shift(), 300 + shift());
    second.getBoundingClientRect = () => rect(300 + shift(), 500 + shift());

    await user.click(screen.getByRole("button", { name: "较宽" }));

    expect(scrollTop).toBe(20);
  });

  it("keeps the paper at the top without an offset", async () => {
    const user = userEvent.setup();
    renderView();

    const container = article();
    let scrollTop = 0;
    Object.defineProperty(container, "scrollTop", {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    container.getBoundingClientRect = () => rect(100, 600);

    const [first, second] = Array.from(container.children);
    first.getBoundingClientRect = () => rect(100, 300);
    second.getBoundingClientRect = () => rect(300, 500);

    await user.click(screen.getByRole("button", { name: "较宽" }));

    expect(scrollTop).toBe(0);
  });
});
