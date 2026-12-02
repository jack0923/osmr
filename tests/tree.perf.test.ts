import { describe, expect, it } from "vitest";
import { buildTree, visibleRows } from "../src/lib/tree";
import type { TreeEntry } from "../src/types/ipc";

function makeEntries(directoryCount: number, filesPerDirectory: number): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (let directory = 0; directory < directoryCount; directory += 1) {
    const directoryId = `dir-${directory}`;
    entries.push({
      id: directoryId,
      parentId: null,
      kind: "directory",
      name: directoryId,
      relativePath: directoryId,
    });
    for (let file = 0; file < filesPerDirectory; file += 1) {
      const id = `${directoryId}/file-${file}.md`;
      entries.push({
        id,
        parentId: directoryId,
        kind: "file",
        name: `file-${file}.md`,
        relativePath: id,
      });
    }
  }
  return entries;
}

describe("tree performance (Constitution IV)", () => {
  it("flattens 10,000 visible rows within a 16ms frame budget", () => {
    const entries = makeEntries(100, 100);
    const model = buildTree(entries);
    const expanded = new Set(
      entries.filter((entry) => entry.kind === "directory").map((entry) => entry.id),
    );

    let best = Number.POSITIVE_INFINITY;
    let rows = visibleRows(model, expanded);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const started = performance.now();
      rows = visibleRows(model, expanded);
      best = Math.min(best, performance.now() - started);
    }

    expect(rows).toHaveLength(10100);
    expect(best).toBeLessThan(16);
  });

  it("builds a 10,000-entry model without pathological cost", () => {
    const entries = makeEntries(100, 100);
    const started = performance.now();
    const model = buildTree(entries);
    const elapsed = performance.now() - started;
    expect(model.nodes.size).toBe(10100);
    expect(elapsed).toBeLessThan(500);
  });
});
