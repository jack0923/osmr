// 目录树增量 patch 的纯函数变换(workspace-watching 设计 D10)。
//
// 树条目以相对斜杠路径为 id,这些函数只做按 id/前缀的合并、剪枝与
// 重映射,全部幂等:重复施加或与扫描批次交错都不会破坏收敛。

import type { TreeEntry, WatchRename } from "../../types/ipc";

/** 按 id 幂等合并(新增条目,已存在同 id 者被覆盖)。 */
export function mergeEntries(
  previous: TreeEntry[],
  incoming: TreeEntry[],
): TreeEntry[] {
  if (incoming.length === 0) return previous;
  const merged = new Map(previous.map((entry) => [entry.id, entry]));
  for (const entry of incoming) merged.set(entry.id, entry);
  return Array.from(merged.values());
}

/** 改名映射:id 精确相等或带 `from/` 前缀者改为 `to` 系路径。 */
export function remapPath(id: string, from: string, to: string): string {
  if (id === from) return to;
  if (id.startsWith(`${from}/`)) return `${to}${id.slice(from.length)}`;
  return id;
}

/** 施加一组改名(按序),同时重映射 `id` 与 `parentId`(设计 D4)。 */
export function applyRenames(
  entries: TreeEntry[],
  renames: WatchRename[],
): TreeEntry[] {
  if (renames.length === 0) return entries;
  return entries.map((entry) => {
    let id = entry.id;
    let parent = entry.parentId;
    for (const rename of renames) {
      id = remapPath(id, rename.from, rename.to);
      if (parent !== null) parent = remapPath(parent, rename.from, rename.to);
    }
    return id === entry.id && parent === entry.parentId
      ? entry
      : { ...entry, id, parentId: parent };
  });
}

/** 按路径移除:删除 id 精确相等或以 `path/` 为前缀的全部条目。 */
export function removePaths(
  entries: TreeEntry[],
  paths: string[],
): TreeEntry[] {
  if (paths.length === 0) return entries;
  const removed = new Set(paths);
  return entries.filter((entry) => {
    if (removed.has(entry.id)) return false;
    for (const path of paths) {
      if (entry.id.startsWith(`${path}/`)) return false;
    }
    return true;
  });
}

/**
 * 清理不再含任何文档后代的目录节点:先收集所有文件 id 的祖先前缀,
 * 目录节点不在集合中即删除。
 */
export function pruneEmptyAncestors(entries: TreeEntry[]): TreeEntry[] {
  const ancestors = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== "file") continue;
    let index = entry.id.indexOf("/");
    while (index > 0) {
      ancestors.add(entry.id.slice(0, index));
      index = entry.id.indexOf("/", index + 1);
    }
  }
  return entries.filter(
    (entry) => entry.kind === "file" || ancestors.has(entry.id),
  );
}

/** 组合 reducer:新增 → 改名 → 删除 → 孤儿祖先清理(幂等,可交错调用)。 */
export function applyTreePatch(
  entries: TreeEntry[],
  patch: {
    adds?: TreeEntry[];
    renames?: WatchRename[];
    deletes?: string[];
  },
): TreeEntry[] {
  let next = mergeEntries(entries, patch.adds ?? []);
  next = applyRenames(next, patch.renames ?? []);
  next = removePaths(next, patch.deletes ?? []);
  return pruneEmptyAncestors(next);
}