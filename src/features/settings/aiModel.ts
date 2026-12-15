// 模型配置的纯函数:输入规范化、预设查找与错误码到文案。
//
// 校验口径与 Rust 后端一致(后端仍是最终裁定者),前端先做一遍以便
// 立即给出就地提示;错误文案是稳定错误码的本地副本,后端 message
// 带有更具体的上游说明时优先于它。

import type { AiPresetModel, AiProvider } from "../../types/ipc";

export const MAX_MODEL_ID_LEN = 200;
export const MAX_API_KEY_LEN = 512;

/** 自定义模型在模型下拉中的哨兵值。 */
export const CUSTOM_MODEL_OPTION = "__custom__";

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** 模型 ID 允许的字符:字母数字与 `/ . - _ : @`(与后端一致)。 */
function isAllowedModelCharacter(character: string): boolean {
  return /[A-Za-z0-9/.\-_:@]/.test(character);
}

/**
 * 规范化模型 ID:去首尾空白后长度 1–200,且全部字符在允许集内
 * (空白与控制字符必然被拒绝);非法返回 null。
 */
export function normalizeModelIdInput(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_MODEL_ID_LEN) return null;
  for (const character of trimmed) {
    if (!isAllowedModelCharacter(character)) return null;
  }
  return trimmed;
}

/**
 * 规范化 API Key:去首尾空白后非空、≤512 字符、无控制字符;
 * 非法返回 null。密钥内容绝不进入日志或错误信息。
 */
export function normalizeApiKeyInput(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_API_KEY_LEN) return null;
  if (containsControlCharacter(trimmed)) return null;
  return trimmed;
}

/** 在服务商预设中查找模型;未命中返回 null(自定义模型)。 */
export function findPreset(
  provider: AiProvider | undefined,
  id: string,
): AiPresetModel | null {
  return provider?.models.find((model) => model.id === id) ?? null;
}

/** 错误码到本地文案;未知错误码返回 null(由调用方回退到后端 message)。 */
export function aiErrorMessage(code: string): string | null {
  switch (code) {
    case "AI_CATALOG_FAILED":
      return "模型目录获取失败，请稍后重试。";
    case "AI_NOT_CONFIGURED":
      return "请先完成模型配置：选择服务商并保存 API Key。";
    case "AI_AUTH_FAILED":
      return "密钥无效或已过期，请检查后重试。";
    case "AI_MODEL_REJECTED":
      return "该模型不可用，请更换模型后重试。";
    case "AI_REQUEST_FAILED":
      return "无法连接到所选服务商，请检查网络后重试。";
    case "INVALID_AI_CONFIG":
      return "配置不合法，请重新选择服务商和模型。";
    default:
      return null;
  }
}