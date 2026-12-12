import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DocumentView } from "../src/components/DocumentView";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  readImage: vi.fn(),
}));

const DOC: DocumentContent = {
  path: "/srv/project/docs/guide.md",
  relativePath: "docs/guide.md",
  content: "# guide",
  hash: "hash-1",
  eol: "lf",
  hadBom: false,
  sizeBytes: 7,
  modifiedAt: 1_700_000_000_000,
  kind: "markdown",
  remoteSignature: { mtime: 1_700_000_000, size: 7 },
};

const noop = () => {};

function renderDocument(onEdit?: () => void) {
  render(
    <ReadingWidthProvider>
      <DocumentView
        document={DOC}
        mode="readonly"
        html="<h1>guide</h1>"
        editorText=""
        isDirty={false}
        isSaving={false}
        conflict={null}
        previewDegraded={false}
        findQuery=""
        findActiveIndex={-1}
        onFindResults={noop}
        onEdit={onEdit}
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

describe("远程工作区只读边界", () => {
  it("远程文档不渲染编辑入口", () => {
    renderDocument(undefined);
    expect(
      screen.queryByRole("button", { name: "编辑" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("只读")).toBeInTheDocument();
  });

  it("本地文档仍保留编辑入口", () => {
    renderDocument(noop);
    expect(screen.getByRole("button", { name: "编辑" })).toBeInTheDocument();
  });
});