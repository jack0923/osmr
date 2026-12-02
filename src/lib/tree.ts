// Flat scan entries -> tree model -> visible (virtualized) rows.
//
// Directories are sorted before files, names sort case-insensitively, and
// directories without any Markdown descendant are pruned from the visible
// rows. Only direct children are stored, so flattening is a cheap traversal.

import type { TreeEntry } from "../types/ipc";

export interface TreeNode extends TreeEntry {
  hasMarkdown: boolean;
  children: string[];
}

export interface TreeModel {
  nodes: Map<string, TreeNode>;
  roots: string[];
}

export interface TreeRow {
  node: TreeNode;
  depth: number;
  expanded: boolean;
  hasChildren: boolean;
}

export function compareTreeEntries(a: TreeEntry, b: TreeEntry): number {
  if (a.kind !== b.kind) {
    return a.kind === "directory" ? -1 : 1;
  }
  const aName = a.name.toLowerCase();
  const bName = b.name.toLowerCase();
  if (aName < bName) return -1;
  if (aName > bName) return 1;
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return 0;
}

export function buildTree(entries: Iterable<TreeEntry>): TreeModel {
  const nodes = new Map<string, TreeNode>();
  for (const entry of entries) {
    nodes.set(entry.id, {
      ...entry,
      hasMarkdown: entry.kind === "file",
      children: [],
    });
  }

  const roots: string[] = [];
  for (const node of nodes.values()) {
    if (node.parentId !== null && nodes.has(node.parentId)) {
      nodes.get(node.parentId)!.children.push(node.id);
    } else {
      node.parentId = null;
      roots.push(node.id);
    }
  }

  for (const node of nodes.values()) {
    if (node.kind !== "file") continue;
    let current: TreeNode | undefined = node;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      current.hasMarkdown = true;
      current = current.parentId ? nodes.get(current.parentId) : undefined;
    }
  }

  const compareIds = (a: string, b: string): number => {
    const left = nodes.get(a);
    const right = nodes.get(b);
    if (!left || !right) return 0;
    return compareTreeEntries(left, right);
  };
  for (const node of nodes.values()) {
    node.children.sort(compareIds);
  }
  roots.sort(compareIds);

  return { nodes, roots };
}

/** Flatten to the rows currently visible, honouring expansion and pruning. */
export function visibleRows(
  model: TreeModel,
  expanded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (id: string, depth: number): void => {
    const node = model.nodes.get(id);
    if (!node) return;
    if (node.kind === "directory" && !node.hasMarkdown) return;
    const isExpanded = node.kind === "directory" && expanded.has(node.id);
    rows.push({
      node,
      depth,
      expanded: isExpanded,
      hasChildren: node.children.length > 0,
    });
    if (isExpanded) {
      for (const childId of node.children) visit(childId, depth + 1);
    }
  };
  for (const rootId of model.roots) visit(rootId, 0);
  return rows;
}

/** Ancestor directory ids for a relative path (`a/b/c.md` -> `a`, `a/b`). */
export function ancestorsOf(relativePath: string): string[] {
  const parts = relativePath.split("/");
  const ancestors: string[] = [];
  let accumulated = "";
  for (let index = 0; index < parts.length - 1; index += 1) {
    accumulated = accumulated ? `${accumulated}/${parts[index]}` : parts[index];
    ancestors.push(accumulated);
  }
  return ancestors;
}

export function countFiles(model: TreeModel): number {
  let count = 0;
  for (const node of model.nodes.values()) {
    if (node.kind === "file") count += 1;
  }
  return count;
}
