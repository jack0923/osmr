import { describe, expect, it } from "vitest";
import type { TreeEntry } from "../src/types/ipc";
import {
  applyRenames,
  applyTreePatch,
  mergeEntries,
  pruneEmptyAncestors,
  removePaths,
} from "../src/features/workspace/treePatch";

function file(id: string, parentId: string | null = null): TreeEntry {
  return { id, parentId, kind: "file", name: id.split("/").pop() ?? id, relativePath: id };
}

function dir(id: string, parentId: string | null = null): TreeEntry {
  return { id, parentId, kind: "directory", name: id.split("/").pop() ?? id, relativePath: id };
}

describe("mergeEntries", () => {
  it("merges new entries and overwrites same ids", () => {
    const a = file("a.md");
    const b = file("b.md");
    const a2 = { ...file("a.md"), name: "A.md" };
    const merged = mergeEntries([a, b], [a2, file("c.md")]);
    const byId = new Map(merged.map((e) => [e.id, e]));
    expect(byId.size).toBe(3);
    expect(byId.get("a.md")?.name).toBe("A.md");
  });
});

describe("applyRenames", () => {
  it("remaps exact ids and subtree prefixes on id and parentId", () => {
    const entries = [dir("docs"), file("docs/a", "docs"), file("docs/sub/b", "docs/sub"), dir("docs/sub")];
    const renamed = applyRenames(entries, [{ from: "docs", to: "notes" }]);
    const byId = new Map(renamed.map((e) => [e.id, e]));
    expect(byId.has("notes")).toBe(true);
    expect(byId.has("docs")).toBe(false);
    expect(byId.get("notes/a")?.parentId).toBe("notes");
    expect(byId.get("notes/sub/b")?.parentId).toBe("notes/sub");
    expect(byId.has("notes/sub")).toBe(true);
  });

  it("applies multiple renames in sequence", () => {
    const entries = [file("a/x.md", "a")];
    const renamed = applyRenames(entries, [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
    ]);
    expect(renamed[0].id).toBe("c/x.md");
    expect(renamed[0].parentId).toBe("c");
  });
});

describe("removePaths", () => {
  it("removes exact matches, subtree prefixes and keeps unrelated nodes", () => {
    const entries = [dir("docs"), file("docs/a.md", "docs"), file("docs-x.md"), file("b.md")];
    const kept = removePaths(entries, ["docs/a.md", "docs-x.md"]);
    const ids = new Set(kept.map((e) => e.id));
    expect(ids.has("docs/a.md")).toBe(false);
    // 目录前缀删除:docs/sub 整个子树消失
    const subtree = [dir("docs"), dir("docs/sub"), file("docs/sub/x.md", "docs/sub"), file("b.md")];
    const kept2 = removePaths(subtree, ["docs/sub"]);
    expect(kept2.map((e) => e.id)).toEqual(["docs", "b.md"]);

    const byId = new Map(kept.map((e) => [e.id, e]));
    expect(byId.has("docs")).toBe(true);
    expect(byId.has("b.md")).toBe(true);
  });
});

describe("pruneEmptyAncestors", () => {
  it("drops directory nodes without document descendants", () => {
    const entries = [
      dir("docs"),
      dir("empty"),
      dir("docs/sub"),
      file("docs/sub/x.md", "docs/sub"),
    ];
    const pruned = pruneEmptyAncestors(entries);
    const ids = new Set(pruned.map((e) => e.id));
    expect(ids.has("docs")).toBe(true);
    expect(ids.has("docs/sub")).toBe(true);
    expect(ids.has("empty")).toBe(false);
  });
});

describe("applyTreePatch", () => {
  it("applies adds, renames and deletes in one pass", () => {
    const base = [dir("docs"), file("docs/a.md", "docs")];
    const next = applyTreePatch(base, {
      adds: [file("docs/b.md", "docs")],
      renames: [{ from: "docs", to: "notes" }],
      deletes: ["notes/a.md"],
    });
    const ids = new Set(next.map((e) => e.id));
    expect(ids.has("notes/b.md")).toBe(true);
    expect(ids.has("notes/a.md")).toBe(false);
    expect(ids.has("notes")).toBe(true);
    expect(ids.has("docs")).toBe(false);
  });
});