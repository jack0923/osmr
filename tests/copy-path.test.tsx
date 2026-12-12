import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  readImage: vi.fn(),
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => <div />,
}));

import { DocumentView } from "../src/components/DocumentView";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";
import { ToastHost } from "../src/components/ToastHost";
import { dismissToast } from "../src/lib/toast";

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

function renderReadonly() {
  return render(
    <ReadingWidthProvider>
      <ToastHost />
      <DocumentView
        document={DOC}
        mode="readonly"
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

beforeEach(() => {
  vi.clearAllMocks();
  dismissToast();
});

describe("document path copy", () => {
  it("copies the displayed path and shows a transient confirmation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderReadonly();
    fireEvent.click(
      screen.getByRole("button", { name: `复制路径：${DOC.relativePath}` }),
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(DOC.relativePath));
    expect(await screen.findByText("已复制")).toBeInTheDocument();
  });

  it("surfaces a failure when the clipboard write is rejected", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderReadonly();
    fireEvent.click(
      screen.getByRole("button", { name: `复制路径：${DOC.relativePath}` }),
    );

    expect(await screen.findByText("复制失败")).toBeInTheDocument();
  });
});