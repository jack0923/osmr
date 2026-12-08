// 工作现场快照的存取形状(workspace-persistence 设计 D1):
// namespace `reading-session`,v1 值 { version, documents, activeIndex }。
// documents 按打开顺序排列,activeIndex 指向当前活动文档;当前单文档形态写入
// 恒为 1 项,列表形状为多标签路线图零升版预留。快照来自持久化存储,属于不可信
// 输入,读取前必须按固定形状校验:
// - 版本不符、documents/activeIndex 结构非法、任一路径不安全 → 整体视为不存在;
// - 单项滚动/选区数值越界(负数、非整数)→ 只丢弃该项,其余合法项照常保留。

import { isSafeRelativePath } from "./lastDocument";

export const READING_SESSION_NAMESPACE = "reading-session";

export const READING_SESSION_VERSION = 1;

/** UTF-16 文本偏移区间;方向跟随原选区(anchor 可在 focus 之后)。 */
export interface ReadingSelection {
  anchor: number;
  focus: number;
}

export interface ReadingDocumentSnapshot {
  relativePath: string;
  /** 文档原始字节 SHA-256,还原选区时用于内容一致性门控。 */
  contentHash: string;
  /** 整数像素滚动位置。 */
  scrollTop: number;
  selection: ReadingSelection | null;
}

export interface ReadingSessionSnapshot {
  version: 1;
  documents: ReadingDocumentSnapshot[];
  activeIndex: number;
}

/** 只读正文容器当前现场(捕获与上报共用)。 */
export interface ReadingPosition {
  scrollTop: number;
  selection: ReadingSelection | null;
}

/**
 * 一次成功打开工作区后的待恢复项:session 非空即有现场快照,
 * 为 null 表示仅由 `last-document` 回退到文档、不还原位置。
 */
export interface ReadingRestore {
  relativePath: string;
  session: ReadingDocumentSnapshot | null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** 结构合法时为选区或 null;结构非法返回 undefined(由调用方区分处理)。 */
function parseSelection(value: unknown): ReadingSelection | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (!isNonNegativeInteger(record.anchor) || !isNonNegativeInteger(record.focus)) {
    return undefined;
  }
  return { anchor: record.anchor, focus: record.focus };
}

/** 位置数值非法(负数、非整数)返回 null,由调用方只丢弃该项。 */
function parsePosition(record: Record<string, unknown>): ReadingPosition | null {
  if (!isNonNegativeInteger(record.scrollTop)) return null;
  const selection = parseSelection(record.selection);
  if (selection === undefined) return null;
  return { scrollTop: record.scrollTop, selection };
}

/**
 * 解析并校验存储值;快照不存在或结构非法返回 null。
 * 非活动项及活动项的位置数值越界只丢弃对应文档项;活动项被丢弃时视为无现场。
 */
export function parseReadingSession(value: unknown): ReadingSessionSnapshot | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== READING_SESSION_VERSION) return null;
  if (!Array.isArray(record.documents)) return null;
  const raw = record.documents;
  const activeIndex = record.activeIndex;
  if (!isNonNegativeInteger(activeIndex) || activeIndex >= raw.length) {
    return null;
  }

  const documents: ReadingDocumentSnapshot[] = [];
  let activeResolved: number | null = null;
  for (let index = 0; index < raw.length; index += 1) {
    const item: unknown = raw[index];
    if (typeof item !== "object" || item === null) return null;
    const entry = item as Record<string, unknown>;
    const { relativePath, contentHash } = entry;
    // 路径是快照的安全前提:任一项非法即整体作废(规格场景)。
    if (typeof relativePath !== "string" || !isSafeRelativePath(relativePath)) {
      return null;
    }
    if (typeof contentHash !== "string") return null;
    const position = parsePosition(entry);
    if (!position) continue; // 单项数值越界:只丢弃该项。
    documents.push({
      relativePath,
      contentHash,
      scrollTop: position.scrollTop,
      selection: position.selection,
    });
    if (index === activeIndex) activeResolved = documents.length - 1;
  }
  if (activeResolved === null) return null;
  return {
    version: READING_SESSION_VERSION,
    documents,
    activeIndex: activeResolved,
  };
}

/** 归一化一次现场写入:单文档 v1 形状,位置取非负整数像素。 */
export function buildReadingSession(
  document: ReadingDocumentSnapshot,
): ReadingSessionSnapshot {
  return {
    version: READING_SESSION_VERSION,
    documents: [
      {
        relativePath: document.relativePath,
        contentHash: document.contentHash,
        scrollTop: Math.max(0, Math.round(document.scrollTop)),
        selection: document.selection
          ? {
              anchor: Math.max(0, Math.round(document.selection.anchor)),
              focus: Math.max(0, Math.round(document.selection.focus)),
            }
          : null,
      },
    ],
    activeIndex: 0,
  };
}

/** 快照中当前活动文档;无快照或无活动项时返回 null。 */
export function activeReadingDocument(
  snapshot: ReadingSessionSnapshot | null,
): ReadingDocumentSnapshot | null {
  if (!snapshot) return null;
  return snapshot.documents[snapshot.activeIndex] ?? null;
}
