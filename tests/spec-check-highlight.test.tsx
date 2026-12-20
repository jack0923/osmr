import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { DocumentContent } from "../src/types/ipc";
import { findSpecCheckTarget } from "../src/lib/specCheckHighlight";

vi.mock("../src/api/commands", () => ({ readImage: vi.fn() }));
vi.mock("../src/components/MarkdownEditor", () => ({ MarkdownEditor: () => null }));
import { DocumentView } from "../src/components/DocumentView";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

const source = "### Requirement: R\n\nThis must work.\n\nThis must work.\n";
const doc: DocumentContent = {
  path: "/ws/spec.md",
  relativePath: "spec.md",
  content: source,
  hash: "1",
  eol: "lf",
  hadBom: false,
  sizeBytes: source.length,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};
const noop = () => {};
const html = "<h3>Requirement: R</h3><p>This must work.</p><p>This must work.</p>";
const props: ComponentProps<typeof DocumentView> = {
  document: doc,
  mode: "readonly",
  html,
  editorText: source,
  isDirty: false,
  isSaving: false,
  conflict: null,
  previewDegraded: false,
  findQuery: "",
  findActiveIndex: -1,
  onFindResults: noop,
  onExitEdit: noop,
  onSave: noop,
  onEditorChange: noop,
  onReloadConflict: noop,
  onDismissConflict: noop,
  onOpenExternal: noop,
};

describe("spec check source mapping", () => {
  it("maps repeated lines by occurrence and refuses changed or ambiguous rendering", () => {
    const container = document.createElement("article");
    container.innerHTML = html;
    const anchor = { source, line: 4 };
    expect(findSpecCheckTarget(container, source, anchor)).toBe(
      container.querySelectorAll("p")[1],
    );
    expect(findSpecCheckTarget(container, source + "changed", anchor)).toBeNull();
    container.querySelector("p")?.remove();
    expect(findSpecCheckTarget(container, source, anchor)).toBeNull();
    expect(findSpecCheckTarget(container, source, { source, line: 999 })).toBeNull();
  });

  it("highlights and scrolls the selected occurrence, then clears it on replacement or edit", () => {
    const scroll = vi.fn();
    const previous = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      const highlight = { relativePath: "spec.md", anchor: { source, line: 4 } };
      const view = render(
        <ReadingWidthProvider>
          <DocumentView {...props} checkHighlight={highlight} />
        </ReadingWidthProvider>,
      );
      const article = screen.getByRole("article", { name: "文档内容：spec.md" });
      const paragraphs = article.querySelectorAll("p");
      expect(paragraphs[0]).not.toHaveClass("spec-check-highlight");
      expect(paragraphs[1]).toHaveClass("spec-check-highlight");
      expect(scroll).toHaveBeenCalledWith({ block: "center" });
      view.rerender(
        <ReadingWidthProvider>
          <DocumentView {...props} checkHighlight={null} />
        </ReadingWidthProvider>,
      );
      expect(article.querySelector(".spec-check-highlight")).toBeNull();
      view.rerender(
        <ReadingWidthProvider>
          <DocumentView {...props} checkHighlight={highlight} />
        </ReadingWidthProvider>,
      );
      view.rerender(
        <ReadingWidthProvider>
          <DocumentView
            {...props}
            document={{ ...doc, path: "/ws/other.md", relativePath: "other.md" }}
            checkHighlight={highlight}
          />
        </ReadingWidthProvider>,
      );
      expect(document.querySelector(".spec-check-highlight")).toBeNull();
      view.rerender(
        <ReadingWidthProvider>
          <DocumentView
            {...props}
            document={{ ...doc, content: source + "changed" }}
            checkHighlight={highlight}
          />
        </ReadingWidthProvider>,
      );
      expect(document.querySelector(".spec-check-highlight")).toBeNull();
      view.rerender(
        <ReadingWidthProvider>
          <DocumentView {...props} mode="editing" checkHighlight={highlight} />
        </ReadingWidthProvider>,
      );
      expect(document.querySelector(".spec-check-highlight")).toBeNull();
    } finally {
      HTMLElement.prototype.scrollIntoView = previous;
    }
  });
});
