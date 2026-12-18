import { resolveOpenPath } from "../../api/commands";
import type { OpenPathResolution } from "../../types/ipc";

/** 多个打开路径同时到达时，其余路径被忽略的简短提示。 */
export const IGNORED_OPEN_PATHS_MESSAGE =
  "一次只能打开一个文件或文件夹，其余已忽略";

/**
 * 依序校验候选打开路径，返回第一个受支持的路径及其归属判定。
 *
 * 受支持范围由后端 `resolveOpenPath` 统一判定（存在的目录或受支持的
 * Markdown/YAML 文档）；不存在、不支持扩展名等路径被跳过，不阻塞后续
 * 候选。全部不受支持时抛出首个错误，保持单路径调用的错误语义。
 */
export async function resolveFirstSupportedOpenPath(
  paths: string[],
): Promise<OpenPathResolution> {
  let firstError: unknown;
  for (const path of paths) {
    try {
      return await resolveOpenPath(path);
    } catch (reason) {
      if (firstError === undefined) firstError = reason;
    }
  }
  throw firstError ?? new Error("没有可打开的路径");
}
