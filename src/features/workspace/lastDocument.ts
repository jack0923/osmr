// 最后打开文档的存取形状（workspace-persistence 设计 D10）：
// namespace `last-document`，值 { version: 1, relativePaths: string[] }：
// 数组按打开顺序去重、末项为最近、上限 16（超限淘汰最早）；当前消费方只取末项，
// 多标签落地后按数组顺序恢复全部、活动标签为末项。
// 相对路径来自持久化存储，属于不可信输入，读取前必须校验形状。

export const LAST_DOCUMENT_NAMESPACE = "last-document";

/** 记录条数上限（超限淘汰最早，见设计 D10）。 */
export const MAX_LAST_DOCUMENTS = 16;

export interface LastDocumentRecord {
  version: 1;
  relativePaths: string[];
}

/** 相对路径形状：非空、无反斜杠、无空段/`.`/`..` 段、不以 `/` 开头。 */
export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.startsWith("/") || path.includes("\\")) {
    return false;
  }
  return path.split("/").every((segment) => {
    return segment.length > 0 && segment !== "." && segment !== "..";
  });
}

/**
 * 从既有存储值提取合法路径列表；形状非法、含危险项或旧形态一律视为空
 * （设计 D10：写入方保证逐项合法，损坏整体作废）。
 */
export function extractLastDocumentPaths(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const record = value as Record<string, unknown>;
  if (record.version !== 1 || !Array.isArray(record.relativePaths)) return [];
  const paths = record.relativePaths;
  if (!paths.every((p) => typeof p === "string" && isSafeRelativePath(p))) {
    return [];
  }
  return paths.filter((p) => typeof p === "string") as string[];
}

/**
 * 解析并校验存储值；返回最近打开的相对路径（数组末项）。
 * 损坏或空记录返回 null（越界路径走既有文件访问校验兜底）。
 */
export function parseLastDocumentRecord(value: unknown): string | null {
  const paths = extractLastDocumentPaths(value);
  return paths.length > 0 ? paths[paths.length - 1] : null;
}

/**
 * 合并一次成功打开：同一路径去重置顶，超出上限淘汰最早（设计 D10）。
 */
export function pushLastDocument(value: unknown, relativePath: string): LastDocumentRecord {
  const next = extractLastDocumentPaths(value).filter(
    (path) => path !== relativePath,
  );
  next.push(relativePath);
  while (next.length > MAX_LAST_DOCUMENTS) next.shift();
  return { version: 1, relativePaths: next };
}