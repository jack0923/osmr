// Map backend error codes to concise Simplified Chinese messages.

import type { AppError } from "../types/ipc";

const MESSAGES: Record<string, string> = {
  NO_WORKSPACE: "尚未打开工作区，请先选择一个文件夹。",
  INVALID_PATH: "路径无效或包含非法字符，已拒绝访问。",
  OUTSIDE_WORKSPACE: "该路径不在当前工作区内，已拒绝访问。",
  NOT_A_DIRECTORY: "所选路径不是文件夹，请重新选择。",
  NOT_A_FILE: "目标不是普通文件（可能是目录或符号链接）。",
  NOT_FOUND: "文件或目录不存在，可能已被移动或删除。",
  FILE_TOO_LARGE: "文件超过大小限制，无法处理。",
  UNSUPPORTED_MEDIA_TYPE: "不支持的文件类型（仅支持 .md、.markdown 与白名单图片）。",
  DECODE_ERROR: "文件不是有效的 UTF-8 文本，无法打开或保存。",
  NO_EDIT_SESSION: "当前文档处于只读模式，保存被系统拒绝。",
  EDIT_SESSION_ACTIVE: "已有其他文档处于编辑状态，请先结束当前编辑。",
  EDIT_SESSION_MISMATCH: "编辑会话与当前文档不匹配。",
  CONFLICT: "文件已被外部修改，保存被阻止。请重新加载磁盘版本或取消保存。",
  SCAN_CANCELLED: "扫描已取消。",
  SCAN_IN_PROGRESS: "已有扫描正在进行。",
  FONT_ENUMERATION_FAILED: "无法读取系统字体列表，已仅显示内置字体。",
  UPDATE_DISABLED: "当前构建不参与更新。",
  UPDATE_CHECK_FAILED: "无法连接更新服务，请稍后重试。",
  UPDATE_DOWNLOAD_FAILED: "更新包下载或签名校验失败，请稍后重试。",
  UPDATE_INSTALL_FAILED: "安装更新失败，请稍后重试。",
  UPDATE_NOT_READY: "没有已就绪的更新。",
  IO_ERROR: "文件系统操作失败，请稍后重试。",
};

export function isAppError(value: unknown): value is AppError {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof (value as { code?: unknown }).code === "string"
  );
}

export function errorCode(error: unknown): string | null {
  if (isAppError(error)) return error.code;
  return null;
}

export function errorMessage(error: unknown): string {
  if (isAppError(error)) {
    return MESSAGES[error.code] ?? error.message ?? "操作失败，请稍后重试。";
  }
  if (typeof error === "string" && error.trim().length > 0) return error;
  if (error instanceof Error && error.message) return error.message;
  return "操作失败，请稍后重试。";
}
