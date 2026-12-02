import { describe, expect, it } from "vitest";
import {
  ancestorsOf,
  buildTree,
  compareTreeEntries,
  countFiles,
  visibleRows,
} from "../src/lib/tree";
import type { TreeEntry } from "../src/types/ipc";

const entries: TreeEntry[] = [
  { id: "zeta", parentId: null, kind: "directory", name: "zeta", relativePath: "zeta" },
  { id: "alpha", parentId: null, kind: "directory", name: "alpha", relativePath: "alpha" },
  { id: "alpha/nested", parentId: "alpha", kind: "directory", name: "nested", relativePath: "alpha/nested" },
  { id: "alpha/nested/deep.md", parentId: "alpha/nested", kind: "file", name: "deep.md", relativePath: "alpha/nested/deep.md" },
  { id: "alpha/A.md", parentId: "alpha", kind: "file", name: "A.md", relativePath: "alpha/A.md" },
  { id: "README.md", parentId: null, kind: "file", name: "README.md", relativePath: "README.md" },
  { id: "empty", parentId: null, kind: "directory", name: "empty", relativePath: "empty" },
];

describe("buildTree", () => {
  it("propagates hasMarkdown to ancestors and prunes empty directories", () => {
    const model = buildTree(entries);
    expect(model.nodes.size).toBe(entries.length);
    expect(model.nodes.get("alpha")?.hasMarkdown).toBe(true);
    expect(model.nodes.get("alpha/nested")?.hasMarkdown).toBe(true);
    expect(model.nodes.get("empty")?.hasMarkdown).toBe(false);
    expect(countFiles(model)).toBe(3);

    const collapsed = visibleRows(model, new Set());
    expect(collapsed.map((row) => row.node.id)).toEqual(["alpha", "README.md"]);
  });

  it("sorts directories before files and names case-insensitively", () => {
    const model = buildTree([
      { id: "b", parentId: null, kind: "file", name: "b.md", relativePath: "b.md" },
      { id: "A", parentId: null, kind: "file", name: "A.md", relativePath: "A.md" },
      { id: "dir", parentId: null, kind: "directory", name: "dir", relativePath: "dir" },
    ]);
    expect(model.roots).toEqual(["dir", "A", "b"]);
    expect(compareTreeEntries(model.nodes.get("dir")!, model.nodes.get("A")!)).toBeLessThan(0);
  });

  it("flattens expanded rows with depth and child information", () => {
    const model = buildTree(entries);
    const expanded = new Set(["alpha", "alpha/nested"]);
    const rows = visibleRows(model, expanded);
    expect(rows.map((row) => `${row.depth}:${row.node.id}`)).toEqual([
      "0:alpha",
      "1:alpha/nested",
      "2:alpha/nested/deep.md",
      "1:alpha/A.md",
      "0:README.md",
    ]);
    const alphaRow = rows.find((row) => row.node.id === "alpha");
    expect(alphaRow?.expanded).toBe(true);
    expect(alphaRow?.hasChildren).toBe(true);
  });

  it("treats entries with a missing parent as roots", () => {
    const model = buildTree([
      { id: "orphan.md", parentId: "missing", kind: "file", name: "orphan.md", relativePath: "orphan.md" },
    ]);
    expect(model.roots).toEqual(["orphan.md"]);
    expect(model.nodes.get("orphan.md")?.parentId).toBeNull();
  });
});

describe("ancestorsOf", () => {
  it("returns every ancestor directory id", () => {
    expect(ancestorsOf("a/b/c.md")).toEqual(["a", "a/b"]);
    expect(ancestorsOf("root.md")).toEqual([]);
  });
});
