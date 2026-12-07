// 项目级扫描排除规则的存取模块(设计 D2/D3)。
//
// 键 = `mdreader:scan-exclude:<规范化所选路径>`;工作区没有项目级记录(或记录
// 损坏)时由调用方退回预设列表;记录存在则整体取代预设。校验/载入/保存范式
// 与 appearance.ts 一致,写入方目前尚不存在,读通道与数据格式先落地。

import type { StorageLike } from "../settings/appearance";
import { presetPatterns } from "./scanExclusionPresets";

/** 与后端 `compile_exclude_patterns` 的硬上限保持一致。 */
const MAX_PATTERNS = 200;
const MAX_PATTERN_LENGTH = 512;

const KEY_PREFIX = "mdreader:scan-exclude:";

export interface ScanExclusionRecord {
  version: 1;
  patterns: string[];
}

/** 用户所选路径 → 存储键:去尾部分隔符、反斜杠统一为斜杠,不做大小写折叠。 */
export function normalizeRootKey(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.replace(/\\/g, "/");
}

export function storageKey(rootPath: string): string {
  return `${KEY_PREFIX}${normalizeRootKey(rootPath)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function validateScanExclusion(value: unknown): ScanExclusionRecord | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.patterns)) {
    return null;
  }
  const patterns: string[] = [];
  for (const entry of value.patterns) {
    if (typeof entry !== "string" || entry.length === 0) continue;
    if (entry.length > MAX_PATTERN_LENGTH) continue;
    try {
      new RegExp(entry);
    } catch {
      continue;
    }
    if (patterns.length >= MAX_PATTERNS) break;
    patterns.push(entry);
  }
  return { version: 1, patterns };
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadScanExclusion(
  rootPath: string,
  storage: StorageLike | null | undefined = undefined,
): ScanExclusionRecord | null {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(storageKey(rootPath));
  } catch {
    return null;
  }
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return validateScanExclusion(parsed);
}

export function saveScanExclusion(
  rootPath: string,
  record: ScanExclusionRecord,
  storage: StorageLike | null | undefined = undefined,
): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;
  const checked = validateScanExclusion(record);
  if (!checked) return false;
  try {
    store.setItem(storageKey(rootPath), JSON.stringify(checked));
    return true;
  } catch {
    return false;
  }
}

/** 项目级记录整体取代预设;无记录或损坏时退回预设(规格:记录整体取代默认规则)。 */
export function resolveExcludePatterns(
  rootPath: string,
  storage: StorageLike | null | undefined = undefined,
): string[] {
  const record = loadScanExclusion(rootPath, storage);
  return record ? record.patterns : presetPatterns();
}