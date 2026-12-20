// 从工作区扫描条目识别 OpenSpec 文档路径，并构建检查引擎使用的只读模型。
// 纯 TypeScript 模块：不读取文件、不依赖 Tauri 或 React。

import type { TreeEntry } from "../types/ipc";

export interface OpenSpecFile {
  /** 相对工作区根目录的路径。 */
  path: string;
  content: string;
}

export interface SpecRepoDoc {
  capability: string;
  content: string;
  /** 相对工作区根目录的规范主规格路径。 */
  path: string;
}

export interface SpecRepoChange {
  /** 变更目录名（归档目录保留日期前缀）。 */
  slug: string;
  archived: boolean;
  proposal: string | null;
  proposalPath: string | null;
  tasks: string | null;
  tasksPath: string | null;
  specs: Record<string, string>;
  specPaths: Record<string, string>;
}

export interface OpenSpecRepo {
  repoSpecs: SpecRepoDoc[];
  changes: SpecRepoChange[];
}

export interface OpenSpecChangeFolder {
  slug: string;
  archived: boolean;
}

type EntryPath = Pick<TreeEntry, "kind" | "relativePath">;

type ClassifiedFile =
  | { kind: "repoSpec"; capability: string }
  | {
      kind: "change";
      archived: boolean;
      slug: string;
      file: "proposal" | "tasks";
    }
  | {
      kind: "changeSpec";
      archived: boolean;
      slug: string;
      capability: string;
    };

const REPO_SPEC_PATH = /^specs\/([^/]+)\/spec\.md$/i;
const CHANGE_PATH =
  /^changes\/(archive\/)?([^/]+)\/(proposal\.md|tasks\.md|specs\/([^/]+)\/spec\.md)$/i;

function normalizeSlashes(path: string): string {
  return path.replace(/\\/g, "/");
}

function stripOpenSpecPrefix(path: string, prefix: string): string | null {
  const normalized = normalizeSlashes(path);
  if (!prefix) return normalized;
  if (normalized.toLowerCase().startsWith(prefix.toLowerCase())) {
    return normalized.slice(prefix.length);
  }
  return null;
}

function classifyOpenSpecPath(path: string, prefix: string): ClassifiedFile | null {
  const relative = stripOpenSpecPrefix(path, prefix);
  if (relative === null) return null;

  const repoSpec = REPO_SPEC_PATH.exec(relative);
  if (repoSpec) {
    return { kind: "repoSpec", capability: repoSpec[1] };
  }

  const change = CHANGE_PATH.exec(relative);
  if (!change) return null;
  const archived = change[1] !== undefined;
  const slug = change[2];

  if (change[3] === "proposal.md" || change[3] === "tasks.md") {
    return {
      kind: "change",
      archived,
      slug,
      file: change[3] === "proposal.md" ? "proposal" : "tasks",
    };
  }
  return {
    kind: "changeSpec",
    archived,
    slug,
    capability: change[4],
  };
}

function prefixFromPaths(paths: readonly string[]): string {
  return paths.some((path) =>
    normalizeSlashes(path).toLowerCase().startsWith("openspec/"),
  )
    ? "openspec/"
    : "";
}

/**
 * 判断工作区是否包含 OpenSpec 结构，并返回其相对前缀：
 * 普通仓库为 `"openspec/"`；直接打开 `openspec/` 目录时为 `""`；
 * 未发现相关结构时返回 null。
 */
export function resolveOpenSpecPrefix(entries: readonly EntryPath[]): string | null {
  const paths = entries.map((entry) => normalizeSlashes(entry.relativePath));
  if (paths.some((path) => path.toLowerCase().startsWith("openspec/"))) {
    return "openspec/";
  }
  const files = entries
    .filter((entry) => entry.kind === "file")
    .map((entry) => normalizeSlashes(entry.relativePath));
  if (
    files.some((path) => /^config\.ya?ml$/i.test(path) || REPO_SPEC_PATH.test(path))
  ) {
    return "";
  }
  return null;
}

/** 筛选检查所需的 OpenSpec 文件相对路径（排序去重）。 */
export function listOpenSpecFiles(entries: readonly EntryPath[]): string[] {
  const prefix = resolveOpenSpecPrefix(entries);
  if (prefix === null) return [];

  const paths = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== "file") continue;
    const path = normalizeSlashes(entry.relativePath);
    if (classifyOpenSpecPath(path, prefix)) paths.add(path);
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

/** 从扫描目录条目列出 OpenSpec 变更文件夹（即使缺少必需文档也保留）。 */
export function listOpenSpecChanges(
  entries: readonly EntryPath[],
): OpenSpecChangeFolder[] {
  const prefix = resolveOpenSpecPrefix(entries);
  if (prefix === null) return [];

  const folders = new Map<string, OpenSpecChangeFolder>();
  for (const entry of entries) {
    if (entry.kind !== "directory") continue;
    const relative = stripOpenSpecPrefix(entry.relativePath, prefix);
    if (relative === null) continue;
    const archivedMatch = /^changes\/archive\/([^/]+)$/i.exec(relative);
    let slug: string | null = null;
    let archived = false;
    if (archivedMatch) {
      slug = archivedMatch[1];
      archived = true;
    } else {
      const activeMatch = /^changes\/([^/]+)$/i.exec(relative);
      if (activeMatch && activeMatch[1].toLowerCase() !== "archive") {
        slug = activeMatch[1];
      }
    }
    if (slug === null) continue;
    const key = `${archived ? "archive/" : ""}${slug}`;
    if (!folders.has(key)) folders.set(key, { slug, archived });
  }
  return [...folders.values()].sort((a, b) =>
    `${a.archived ? "archive/" : ""}${a.slug}`.localeCompare(
      `${b.archived ? "archive/" : ""}${b.slug}`,
    ),
  );
}

/** 由已读取的 OpenSpec 文件内容构建纯数据模型。 */
export function buildOpenSpecRepo(
  files: readonly OpenSpecFile[],
  prefix?: string,
  folders: readonly OpenSpecChangeFolder[] = [],
): OpenSpecRepo {
  const resolvedPrefix = prefix ?? prefixFromPaths(files.map((file) => file.path));

  const repoSpecs = new Map<string, SpecRepoDoc>();
  const changes = new Map<string, SpecRepoChange>();

  const ensureChange = (slug: string, archived: boolean): SpecRepoChange => {
    const key = `${archived ? "archive/" : ""}${slug}`;
    let change = changes.get(key);
    if (!change) {
      change = {
        slug,
        archived,
        proposal: null,
        proposalPath: null,
        tasks: null,
        tasksPath: null,
        specs: {},
        specPaths: {},
      };
      changes.set(key, change);
    }
    return change;
  };

  for (const folder of folders) {
    ensureChange(folder.slug, folder.archived);
  }

  const orderedFiles = [...files].sort((a, b) =>
    normalizeSlashes(a.path).localeCompare(normalizeSlashes(b.path)),
  );

  for (const file of orderedFiles) {
    const classified = classifyOpenSpecPath(file.path, resolvedPrefix);
    if (!classified) continue;

    if (classified.kind === "repoSpec") {
      if (!repoSpecs.has(classified.capability)) {
        repoSpecs.set(classified.capability, {
          capability: classified.capability,
          content: file.content,
          path: normalizeSlashes(file.path),
        });
      }
      continue;
    }

    const change = ensureChange(classified.slug, classified.archived);

    if (classified.kind === "change") {
      if (classified.file === "proposal" && change.proposal === null) {
        change.proposal = file.content;
        change.proposalPath = normalizeSlashes(file.path);
      } else if (classified.file === "tasks" && change.tasks === null) {
        change.tasks = file.content;
        change.tasksPath = normalizeSlashes(file.path);
      }
    } else if (
      !Object.prototype.hasOwnProperty.call(change.specs, classified.capability)
    ) {
      change.specs[classified.capability] = file.content;
      change.specPaths[classified.capability] = normalizeSlashes(file.path);
    }
  }

  const sortedChanges = [...changes.values()].sort((a, b) =>
    changeKeyOf(a).localeCompare(changeKeyOf(b)),
  );
  const sortedSpecs = [...repoSpecs.values()].sort((a, b) =>
    a.capability.localeCompare(b.capability),
  );

  return { repoSpecs: sortedSpecs, changes: sortedChanges };
}

export function changeKeyOf(change: Pick<SpecRepoChange, "archived" | "slug">): string {
  return `${change.archived ? "archive/" : ""}${change.slug}`;
}
