// 阅读纸面宽度偏好（reading-width 设计 D5）：
// 键 `osmr.reading-width.v1`，值 { version, width }。
// 宽度是低风险的界面偏好：缺失、损坏或不可读时一律静默回退「舒适」，
// 保存失败只返回 false，不抛错、不打断阅读。

export type ReadingWidth = "comfortable" | "wide" | "full";

export const READING_WIDTH_STORAGE_KEY = "osmr.reading-width.v1";

export const READING_WIDTH_VERSION = 1;

export const DEFAULT_READING_WIDTH: ReadingWidth = "comfortable";

export interface ReadingWidthSettings {
  version: 1;
  width: ReadingWidth;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isReadingWidth(value: unknown): value is ReadingWidth {
  return value === "comfortable" || value === "wide" || value === "full";
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** 解析并校验存储值；结构或版本不符返回 null。 */
export function parseReadingWidth(value: unknown): ReadingWidth | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== READING_WIDTH_VERSION) return null;
  return isReadingWidth(record.width) ? record.width : null;
}

export function loadReadingWidth(
  storage: StorageLike | null | undefined = undefined,
): ReadingWidth {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return DEFAULT_READING_WIDTH;

  let raw: string | null;
  try {
    raw = store.getItem(READING_WIDTH_STORAGE_KEY);
  } catch {
    return DEFAULT_READING_WIDTH;
  }
  if (raw === null) return DEFAULT_READING_WIDTH;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_READING_WIDTH;
  }
  return parseReadingWidth(parsed) ?? DEFAULT_READING_WIDTH;
}

export function saveReadingWidth(
  width: ReadingWidth,
  storage: StorageLike | null | undefined = undefined,
): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store || !isReadingWidth(width)) return false;

  const settings: ReadingWidthSettings = {
    version: READING_WIDTH_VERSION,
    width,
  };
  try {
    store.setItem(READING_WIDTH_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
