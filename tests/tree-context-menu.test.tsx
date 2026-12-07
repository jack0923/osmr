import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeEntry } from "../src/types/ipc";
import { buildTree, visibleRows } from "../src/lib/tree";
import { dismissToast } from "../src/lib/toast";
import { ToastHost } from "../src/components/ToastHost";
import { WorkspaceTree } from "../src/components/WorkspaceTree";

const ENTRIES: TreeEntry[] = [
  {
    id: "dir",
    parentId: null,
    kind: "directory",
    name: "docs",
    relativePath: "docs",
  },
  {
    id: "file",
    parentId: "dir",
    kind: "file",
    name: "spec.md",
    relativePath: "docs/spec.md",
  },
];

const rows = visibleRows(buildTree(ENTRIES), new Set(["dir"]));

function renderTree() {
  const onToggle = vi.fn();
  const onSelect = vi.fn();
  const view = render(
    <>
      <ToastHost />
      <WorkspaceTree
        rows={rows}
        activeId="file"
        onToggle={onToggle}
        onSelect={onSelect}
      />
    </>,
  );
  return { ...view, onToggle, onSelect };
}

function mockClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

beforeEach(() => {
  dismissToast();
  vi.clearAllMocks();
  // jsdom 无布局(clientHeight 恒为 0):给虚化器一个非零的滚动视口,
  // 否则不会渲染任何行。
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    value: 320,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    value: 600,
  });
});

describe("tree context menu", () => {
  it("offers 复制文件名 on file rows without changing selection", async () => {
    const { onSelect, onToggle } = renderTree();
    const row = screen.getByText("spec.md").closest('[role="treeitem"]');
    expect(row).not.toBeNull();

    fireEvent.contextMenu(row as Element);

    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "复制文件名" }),
    ).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("offers 复制目录名 on directory rows", async () => {
    renderTree();
    const row = screen.getByText("docs").closest('[role="treeitem"]');
    fireEvent.contextMenu(row as Element);

    expect(
      await screen.findByRole("menuitem", { name: "复制目录名" }),
    ).toBeInTheDocument();
  });

  it("copies the file name to the clipboard and shows a toast", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    renderTree();
    const row = screen.getByText("spec.md").closest('[role="treeitem"]');

    fireEvent.contextMenu(row as Element);
    fireEvent.click(await screen.findByRole("menuitem", { name: "复制文件名" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("spec.md"));
    expect(await screen.findByText("已复制")).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the row", async () => {
    renderTree();
    const row = screen.getByText("spec.md").closest('[role="treeitem"]');
    fireEvent.contextMenu(row as Element);
    const menu = await screen.findByRole("menu");

    fireEvent.keyDown(menu, { key: "Escape" });

    await waitFor(() =>
      expect(screen.queryByRole("menu")).not.toBeInTheDocument(),
    );
    expect(document.activeElement).toBe(row);
  });
});