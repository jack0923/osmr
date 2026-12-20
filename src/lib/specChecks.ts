// 确定性的 OpenSpec 规格检查引擎（SpecLens Checks 风格）。
// 纯 TypeScript 模块：不导入 Tauri、命令层或 React，便于单测与复用。

import {
  AMBIGUITY_TERMS,
  CHECKS,
  formatCheckMessage,
  UNBOUNDED_QUANTIFIERS,
  type CheckId,
  type CheckSeverity,
} from "./specChecksConfig";
import { changeKeyOf, type OpenSpecRepo, type SpecRepoChange } from "./openSpecRepo";

export type { CheckId, CheckSeverity } from "./specChecksConfig";
export { changeKeyOf };

export interface SpecCheckResult {
  /** 稳定的检查编号，如 "SL004"；可见且可检索。 */
  id: CheckId;
  severity: CheckSeverity;
  message: string;
  /** 所属变更键（归档带 "archive/" 前缀），规范主规格的 finding 为 null。 */
  changeKey: string | null;
  /** finding 所在的 capability；变更级 finding 可为 null。 */
  capability: string | null;
  /** 可导航的文档相对路径；无对应文件时为 null。 */
  filePath: string | null;
  /** 上方最近的标题文本（用于定位与测试）。 */
  heading: string | null;
  /** 去除 Markdown 语法后的问题文本片段。 */
  snippet: string | null;
  /** 源码行及检查时内容；没有可靠正文位置时为空。 */
  anchor?: { line: number; source: string } | null;
}

export interface CheckCounts {
  errors: number;
  warnings: number;
  infos: number;
  total: number;
}

export interface SpecCheckOptions {
  /** 同时检查已归档变更的常规内容；默认 false。 */
  includeArchived?: boolean;
}

const SEVERITY_ORDER: Record<CheckSeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
// 只认 `Requirement:` 形式的需求标题；`## Requirements` 等章节标题不算。
const REQUIREMENT_HEADING = /^requirement\s*[:：]/i;
const SCENARIO_HEADING = /^scenario\b/i;
const ADDED_SECTION = /^#{1,6}\s+ADDED\b/im;
const MODALS = ["MUST", "SHALL", "SHOULD", "MAY"] as const;
const MODAL_PATTERNS = new Map<string, RegExp>(
  MODALS.map((modal) => [modal, new RegExp(`\\b${modal}\\b`)]),
);
const CLAUSE_SPLIT = /[;；.。!！?？]+/;
// 模态冲突按更细的意群判断：逗号/冒号连接的是不同义务，不视为同一子句。
const MODAL_CLAUSE_SPLIT = /[;；.。!！?？,，:：]+/;

interface ScannedLine {
  text: string;
  raw: string;
  heading: string | null;
  line: number;
}

function splitLines(markdown: string): string[] {
  return markdown.split(/\r?\n/);
}

/** 扫描可检视行：跳过围栏代码块，清空行内代码，并携带最近标题。 */
function scanLines(markdown: string): ScannedLine[] {
  const out: ScannedLine[] = [];
  let inFence = false;
  let heading: string | null = null;
  for (const [index, line] of splitLines(markdown).entries()) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = HEADING.exec(line);
    if (match) {
      heading = match[2].replace(/`/g, "").trim();
      continue;
    }
    out.push({ text: line.replace(/`[^`]*`/g, " "), raw: line, heading, line: index });
  }
  return out;
}

/** 将 Markdown 源码行还原为接近渲染文本的片段。 */
function toSnippet(raw: string): string | null {
  const cleaned = raw
    .replace(/^\s*(?:[-*+]\s+)?(?:\[[xX ]\]\s+)?/, "")
    .replace(/^\s*\d+\.\s+/, "")
    .replace(/\*\*|__/g, "")
    .replace(/`/g, "")
    .trim();
  return cleaned || null;
}

interface HeadingBlock {
  text: string;
  line: number;
  depth: number;
  /** 下一个标题之前的非空正文行。 */
  body: string[];
  /** 最近的需求标题（用于 Scenario 归属）。 */
  owningRequirement: string | null;
}

function scanHeadingBlocks(markdown: string): HeadingBlock[] {
  const blocks: HeadingBlock[] = [];
  let inFence = false;
  let current: HeadingBlock | null = null;
  let lastRequirement: { text: string; depth: number } | null = null;
  for (const [index, line] of splitLines(markdown).entries()) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = HEADING.exec(line);
    if (heading) {
      const depth = heading[1].length;
      const text = heading[2].replace(/`/g, "").trim();
      const isRequirement = REQUIREMENT_HEADING.test(text);
      if (isRequirement) {
        lastRequirement = { text, depth };
      } else if (lastRequirement && depth <= lastRequirement.depth) {
        // 同级或更浅的其他标题关闭当前需求的作用域。
        lastRequirement = null;
      }
      current = {
        text,
        line: index,
        depth,
        body: [],
        owningRequirement:
          isRequirement || !lastRequirement ? null : lastRequirement.text,
      };
      blocks.push(current);
      continue;
    }
    if (current && line.trim() !== "") current.body.push(line);
  }
  return blocks;
}

function normalizeRequirementText(text: string): string {
  const tokens = text
    .toLowerCase()
    .replace(/^requirement\s*[:：]\s*/, "")
    .match(/[\p{L}\p{N}]+/gu);
  return tokens ? tokens.join(" ") : "";
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitClauses(text: string, separator = CLAUSE_SPLIT): string[] {
  return text
    .split(separator)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0);
}

export function countTaskCompletion(markdown: string): {
  total: number;
  done: number;
} {
  const checkbox = /^\s*[-*]\s+\[([xX ])\]/;
  let total = 0;
  let done = 0;
  let inFence = false;
  for (const line of splitLines(markdown)) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = checkbox.exec(line);
    if (!match) continue;
    total += 1;
    if (match[1].toLowerCase() === "x") done += 1;
  }
  return { total, done };
}

/** 归档目录名及其去掉 `YYYY-MM-DD-` 日期前缀后的可匹配别名。 */
export function archivedSlugAliases(slug: string): string[] {
  const stripped = slug.replace(/^\d{4}-\d{2}-\d{2}-/, "");
  if (stripped !== slug && stripped.length >= 3) return [slug, stripped];
  return [slug];
}

function mentionsSlug(content: string, slug: string): boolean {
  const pattern = new RegExp(`(^|[^\\w-])${escapeRegex(slug)}([^\\w-]|$)`);
  return pattern.test(content);
}

function archivedAliasesToMatch(
  archivedSlug: string,
  repoCapabilities: ReadonlySet<string>,
): string[] {
  const fullDateAlias = /^\d{4}-\d{2}-\d{2}-/.test(archivedSlug)
    ? archivedSlug
    : null;
  return archivedSlugAliases(archivedSlug).filter(
    (alias) => alias === fullDateAlias || !repoCapabilities.has(alias),
  );
}

function mentionsArchivedSlug(
  content: string,
  archivedSlug: string,
  repoCapabilities: ReadonlySet<string>,
): boolean {
  return archivedAliasesToMatch(archivedSlug, repoCapabilities).some((alias) =>
    mentionsSlug(content, alias),
  );
}

interface SpecDocLoc {
  changeKey: string | null;
  capability: string;
  filePath: string | null;
}

interface RequirementEntry extends SpecDocLoc {
  heading: string;
  anchor: { line: number; source: string };
}

type PartialLoc = Partial<
  Pick<SpecCheckResult, "changeKey" | "capability" | "filePath" | "heading" | "snippet" | "anchor">
>;

export function runSpecChecks(
  repo: OpenSpecRepo,
  options: SpecCheckOptions = {},
): SpecCheckResult[] {
  const results: SpecCheckResult[] = [];
  const included = options.includeArchived
    ? repo.changes
    : repo.changes.filter((change) => !change.archived);
  const archived = repo.changes.filter((change) => change.archived);
  const repoCapabilities = new Set(repo.repoSpecs.map((spec) => spec.capability));
  const requirementIndex = new Map<string, RequirementEntry[]>();

  const emit = (
    id: CheckId,
    variant: string,
    params: Record<string, string>,
    loc: PartialLoc,
  ) => {
    const definition: { severity: CheckSeverity } = CHECKS[id];
    results.push({
      id,
      severity: definition.severity,
      message: formatCheckMessage(id, variant, params),
      changeKey: loc.changeKey ?? null,
      capability: loc.capability ?? null,
      filePath: loc.filePath ?? null,
      heading: loc.heading ?? null,
      snippet: loc.snippet ?? null,
      anchor: loc.anchor ?? null,
    });
  };

  const checkSpecDoc = (content: string, loc: SpecDocLoc) => {
    const blocks = scanHeadingBlocks(content);
    for (const block of blocks) {
      const blockLoc = { ...loc, heading: block.text, anchor: { line: block.line, source: content } };
      if (SCENARIO_HEADING.test(block.text)) {
        const params = { scenario: block.text };
        if (!block.owningRequirement) {
          emit("SL004", "orphanScenario", params, blockLoc);
        }
        const body = block.body.join("\n");
        const hasWhen = /\bWHEN\b/.test(body);
        const hasGiven = /\bGIVEN\b/.test(body);
        const hasThen = /\bTHEN\b/.test(body);
        if (hasWhen && !hasThen) {
          emit("SL004", "whenWithoutThen", params, blockLoc);
        }
        if (hasGiven && !hasThen) {
          emit("SL004", "givenWithoutThen", params, blockLoc);
        }
      }
      if (REQUIREMENT_HEADING.test(block.text)) {
        const followedByContent =
          block.body.length > 0 ||
          blocks.some((other) => other.owningRequirement === block.text);
        if (!followedByContent) {
          emit("SL005", "default", { requirement: block.text }, blockLoc);
        }
        const normalized = normalizeRequirementText(block.text);
        if (normalized) {
          const entries = requirementIndex.get(normalized) ?? [];
          entries.push({ ...loc, heading: block.text, anchor: { line: block.line, source: content } });
          requirementIndex.set(normalized, entries);
        }
      }
    }

    for (const line of scanLines(content)) {
      const lineLoc: PartialLoc = {
        ...loc,
        heading: line.heading,
        snippet: toSnippet(line.raw),
        anchor: { line: line.line, source: content },
      };

      // 区分大小写：只有全小写形式属于误用。
      const misuse = line.text.match(/\b(shall|must)\b/g);
      if (misuse) {
        emit("SL020", "default", { word: misuse[0] }, lineLoc);
      }

      const modalClauses = splitClauses(line.text, MODAL_CLAUSE_SPLIT);
      for (const clause of modalClauses) {
        const activeModals = MODALS.filter((modal) =>
          MODAL_PATTERNS.get(modal)!.test(clause),
        );
        if (activeModals.length >= 2) {
          emit("SL021", "default", { modals: activeModals.join(" + ") }, lineLoc);
        }
      }

      for (const term of AMBIGUITY_TERMS) {
        const pattern = new RegExp(`\\b${escapeRegex(term)}(?!\\w)`, "i");
        if (pattern.test(line.text)) {
          emit("SL022", "default", { term }, lineLoc);
        }
      }

      for (const quantifier of UNBOUNDED_QUANTIFIERS) {
        const pattern = new RegExp(`\\b${quantifier}\\b`, "i");
        const inNormativeClause = splitClauses(line.text).some(
          (clause) =>
            pattern.test(clause) &&
            MODALS.some((modal) => MODAL_PATTERNS.get(modal)!.test(clause)),
        );
        if (inNormativeClause) {
          emit("SL023", "default", { term: quantifier }, lineLoc);
        }
      }
    }
  };

  for (const change of included) {
    const key = changeKeyOf(change);
    const changeLoc = { changeKey: key };
    const capabilityNames = Object.keys(change.specs).sort();
    const firstSpecPath =
      capabilityNames
        .map((capability) => change.specPaths[capability] ?? null)
        .find((path) => path !== null) ?? null;

    if (change.proposal === null) {
      emit(
        "SL001",
        "default",
        {},
        {
          ...changeLoc,
          filePath: change.tasksPath ?? firstSpecPath,
        },
      );
    }
    if (change.tasks === null) {
      emit(
        "SL002",
        "default",
        {},
        {
          ...changeLoc,
          filePath: change.proposalPath ?? firstSpecPath,
        },
      );
    }

    for (const capability of capabilityNames) {
      const content = change.specs[capability];
      const loc: SpecDocLoc = {
        changeKey: key,
        capability,
        filePath: change.specPaths[capability] ?? null,
      };
      if (!repoCapabilities.has(capability) && !ADDED_SECTION.test(content)) {
        emit("SL003", "default", { capability }, loc);
      }
      checkSpecDoc(content, loc);
    }

    // SL011：活动变更引用已归档变更；跳过自引用。
    for (const other of archived) {
      if (changeKeyOf(other) === key || other === change) continue;
      const docs: [string | null, string | null][] = [
        [change.proposalPath, change.proposal],
        [change.tasksPath, change.tasks],
      ];
      for (const [filePath, content] of docs) {
        if (content && mentionsArchivedSlug(content, other.slug, repoCapabilities)) {
          const line = splitLines(content).findIndex((value) =>
            mentionsArchivedSlug(value, other.slug, repoCapabilities),
          );
          emit(
            "SL011",
            "default",
            { slug: other.slug },
            { ...changeLoc, filePath, snippet: other.slug, anchor: line >= 0 ? { line, source: content } : null },
          );
          break;
        }
      }
    }

    if (change.tasks && capabilityNames.length > 0) {
      const tasksLower = change.tasks.toLowerCase();
      const mentioned = capabilityNames.some((capability) =>
        tasksLower.includes(capability.toLowerCase()),
      );
      if (!mentioned) {
        emit(
          "SL012",
          "default",
          { capabilities: capabilityNames.join(", ") },
          { ...changeLoc, filePath: change.tasksPath },
        );
      }
    }
  }

  for (const spec of repo.repoSpecs) {
    checkSpecDoc(spec.content, {
      changeKey: null,
      capability: spec.capability,
      filePath: spec.path,
    });
  }

  for (const change of repo.changes) {
    if (!change.tasks) continue;
    const { total, done } = countTaskCompletion(change.tasks);
    if (total === 0) continue;
    const loc = {
      changeKey: changeKeyOf(change),
      filePath: change.tasksPath,
    };
    if (!change.archived && done === total) {
      emit("SL013", "readyToArchive", {}, loc);
    }
    if (change.archived && done < total) {
      emit(
        "SL013",
        "archivedIncomplete",
        { done: String(done), total: String(total) },
        loc,
      );
    }
  }

  for (const entries of requirementIndex.values()) {
    const capabilities = new Set(entries.map((entry) => entry.capability));
    if (capabilities.size < 2) continue;
    for (const entry of entries) {
      const others = [...capabilities]
        .filter((capability) => capability !== entry.capability)
        .sort((a, b) => a.localeCompare(b));
      emit(
        "SL010",
        "default",
        { requirement: entry.heading, others: others.join(", ") },
        { ...entry, snippet: null },
      );
    }
  }

  return results.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.id.localeCompare(b.id) ||
      (a.changeKey ?? "").localeCompare(b.changeKey ?? "") ||
      (a.capability ?? "").localeCompare(b.capability ?? "") ||
      (a.filePath ?? "").localeCompare(b.filePath ?? "") ||
      (a.heading ?? "").localeCompare(b.heading ?? "") ||
      a.message.localeCompare(b.message),
  );
}

export function countBySeverity(results: SpecCheckResult[]): CheckCounts {
  const counts: CheckCounts = {
    errors: 0,
    warnings: 0,
    infos: 0,
    total: results.length,
  };
  for (const result of results) {
    if (result.severity === "error") counts.errors += 1;
    else if (result.severity === "warning") counts.warnings += 1;
    else counts.infos += 1;
  }
  return counts;
}

export function maxSeverity(counts: CheckCounts): CheckSeverity | null {
  if (counts.errors > 0) return "error";
  if (counts.warnings > 0) return "warning";
  if (counts.infos > 0) return "info";
  return null;
}

export function checksForChange(
  results: SpecCheckResult[],
  changeKey: string,
): SpecCheckResult[] {
  return results.filter((result) => result.changeKey === changeKey);
}

export type { SpecRepoChange };
