import { useEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  openWorkspace: vi.fn(),
  scanWorkspace: vi.fn(),
  cancelScan: vi.fn(),
  readDocument: vi.fn(),
  renderMarkdown: vi.fn(),
  readImage: vi.fn(),
  beginEdit: vi.fn(),
  saveDocument: vi.fn(),
  endEdit: vi.fn(),
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="编辑器"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

import * as commands from "../src/api/commands";
import { DocumentView } from "../src/components/DocumentView";
import { useDocument } from "../src/features/document/useDocument";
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

function Harness({ path }: { path: string }) {
  const doc = useDocument();

  useEffect(() => {
    void doc.openFile(path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!doc.document) {
    return <p>{doc.loading ? "loading" : "no-doc"}</p>;
  }

  return (
    <ReadingWidthProvider>
      <DocumentView
        document={doc.document}
        mode={doc.mode}
        html={doc.html}
        editorText={doc.editorText}
        isDirty={doc.isDirty}
        isSaving={doc.isSaving}
        conflict={doc.conflict}
        previewDegraded={doc.previewDegraded}
        findQuery=""
        findActiveIndex={-1}
        onFindResults={noop}
        onEdit={() => void doc.enterEdit()}
        onExitEdit={() => void doc.exitEdit(false)}
        onSave={() => void doc.save()}
        onEditorChange={doc.changeText}
        onReloadConflict={() => void doc.reloadFromDisk()}
        onDismissConflict={doc.dismissConflict}
        onOpenExternal={noop}
      />
    </ReadingWidthProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(commands.readDocument).mockResolvedValue(DOC);
  vi.mocked(commands.renderMarkdown).mockResolvedValue({ html: "<h1>hi</h1>" });
  vi.mocked(commands.beginEdit).mockResolvedValue({
    sessionId: "session-1",
    eol: "lf",
    hadBom: false,
  });
  vi.mocked(commands.saveDocument).mockResolvedValue({
    hash: "hash-2",
    sizeBytes: 13,
    savedAt: 1,
  });
  vi.mocked(commands.endEdit).mockResolvedValue(undefined);
});

describe("document mode state machine", () => {
  it("opens documents read-only and enters editing only on explicit action", async () => {
    render(<Harness path={DOC.path} />);

    const readonlyBadge = await screen.findByText("只读");
    expect(readonlyBadge).toHaveAttribute("data-slot", "badge");
    expect(readonlyBadge).toHaveAttribute("role", "status");
    expect(readonlyBadge).toHaveAttribute("aria-label", "当前处于只读模式");
    expect(screen.queryByLabelText("编辑器")).not.toBeInTheDocument();
    expect(commands.beginEdit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "编辑" }));

    await waitFor(() =>
      expect(commands.beginEdit).toHaveBeenCalledWith(DOC.path, DOC.hash),
    );
    expect(await screen.findByLabelText("编辑器")).toBeInTheDocument();
    expect(screen.getByText("编辑中")).toBeInTheDocument();
  });

  it("tracks dirty state and never auto-saves", async () => {
    render(<Harness path={DOC.path} />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑" }));

    const editor = await screen.findByLabelText("编辑器");
    fireEvent.change(editor, { target: { value: "# hi changed" } });

    expect(screen.getByText("未保存")).toHaveAttribute("data-slot", "badge");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(commands.saveDocument).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(commands.saveDocument).toHaveBeenCalledWith("session-1", "# hi changed"),
    );
    await waitFor(() => expect(screen.queryByText("未保存")).not.toBeInTheDocument());
  });

  it("surfaces external-modification conflicts without discarding edits", async () => {
    vi.mocked(commands.saveDocument).mockRejectedValue({
      code: "CONFLICT",
      message: "文件已被外部修改",
    });

    render(<Harness path={DOC.path} />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑" }));
    fireEvent.change(await screen.findByLabelText("编辑器"), {
      target: { value: "# changed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByText("保存冲突")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重新加载磁盘版本" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消保存" })).toBeInTheDocument();
    expect(screen.getByLabelText("编辑器")).toHaveValue("# changed");
  });

  it("returns to read-only when editing ends without changes", async () => {
    render(<Harness path={DOC.path} />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑" }));
    await screen.findByLabelText("编辑器");

    fireEvent.click(screen.getByRole("button", { name: "完成编辑" }));

    await waitFor(() => expect(commands.endEdit).toHaveBeenCalledWith("session-1"));
    const readonlyBadge = await screen.findByText("只读");
    expect(readonlyBadge).toHaveAttribute("data-slot", "badge");
    expect(readonlyBadge).toHaveAttribute("role", "status");
    expect(readonlyBadge).toHaveAttribute("aria-label", "当前处于只读模式");
    expect(screen.queryByLabelText("编辑器")).not.toBeInTheDocument();
  });
});
