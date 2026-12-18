import type { ComponentProps } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  readImage: vi.fn(),
  translationLookup: vi.fn(),
  translationTranslate: vi.fn(),
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="editor-host" />,
}));

import * as commands from "../src/api/commands";
import { DocumentView } from "../src/components/DocumentView";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

const DOC: DocumentContent = {
  path: "/ws/doc.md",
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
  path: "/ws/config.yaml",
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

function article(): HTMLElement {
  return screen.getByRole("article", { name: "文档内容：doc.md" });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("translation in the document view", () => {
  it("shows the translate entry for Markdown read-only documents", () => {
    renderView();
    expect(screen.getByRole("button", { name: "翻译" })).toBeInTheDocument();
  });

  it("hides the translate entry for YAML documents", () => {
    renderView({ document: YAML_DOC });
    expect(screen.queryByRole("button", { name: "翻译" })).toBeNull();
  });

  it("hides the translate entry while editing", () => {
    renderView({ mode: "editing" });
    expect(screen.queryByRole("button", { name: "翻译" })).toBeNull();
  });

  it("translates in place and exposes the original/translated toggle", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([
      { kind: "translated", text: "第一段" },
      null,
    ]);
    vi.mocked(commands.translationTranslate).mockResolvedValue([
      { kind: "ok", text: "第二段" },
    ]);
    renderView();

    await user.click(screen.getByRole("button", { name: "翻译" }));

    await waitFor(() => {
      expect(article()).toHaveTextContent("第一段");
      expect(article()).toHaveTextContent("第二段");
    });
    expect(commands.translationTranslate).toHaveBeenCalledWith(["Second block"]);
    expect(screen.getByRole("radiogroup", { name: "翻译视图" })).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "原文" }));
    expect(article()).toHaveTextContent("First block");
    expect(article()).toHaveTextContent("Second block");
  });

  it("switches back to original text after translating", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([
      { kind: "translated", text: "第一段" },
      { kind: "translated", text: "第二段" },
    ]);
    renderView();

    await user.click(screen.getByRole("button", { name: "翻译" }));
    await waitFor(() => expect(article()).toHaveTextContent("第一段"));

    await user.click(screen.getByRole("radio", { name: "原文" }));
    expect(article()).toHaveTextContent("First block");
    expect(article()).toHaveTextContent("Second block");

    await user.click(screen.getByRole("radio", { name: "译文" }));
    expect(article()).toHaveTextContent("第一段");
    expect(article()).toHaveTextContent("第二段");
  });

  it("resets translation state when switching documents", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([
      { kind: "translated", text: "第一段" },
      { kind: "translated", text: "第二段" },
    ]);
    const { rerender } = renderView();

    await user.click(screen.getByRole("button", { name: "翻译" }));
    await waitFor(() =>
      expect(screen.getByRole("radiogroup", { name: "翻译视图" })).toBeInTheDocument(),
    );

    const nextDoc = {
      ...DOC,
      path: "/ws/next.md",
      relativePath: "next.md",
      hash: "hash-3",
    };
    rerender(
      <ReadingWidthProvider>
        <DocumentView
          {...baseProps({
            document: nextDoc,
            html: "<p>New document text</p>",
          })}
        />
      </ReadingWidthProvider>,
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "翻译" })).toBeInTheDocument(),
    );
    expect(screen.getByText("New document text")).toBeInTheDocument();
  });
});
