// AI 问答入口的就绪判定：仅读取本地配置与已确认端点，不触发目录刷新
// 也不发起任何网络请求（文档问答设计 D4）。

import { useCallback, useEffect, useRef, useState } from "react";
import { aiConfigGet, aiEndpointGet } from "../../api/commands";

export type AiReadiness =
  "unknown" | "ready" | "not-configured" | "key-missing" | "endpoint-unconfirmed";

/** 配置/密钥/端点变更事件：设置面板保存后通知阅读区的就绪状态刷新。 */
export const AI_CONFIG_CHANGED_EVENT = "osmr:ai-config-changed";

/** 广播配置变化；仅本地事件，不涉及任何网络或存储。 */
export function announceAiConfigChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AI_CONFIG_CHANGED_EVENT));
}

/** 未就绪时的简短引导文案（按钮点击提示）。 */
export function readinessGuidance(readiness: AiReadiness): string {
  switch (readiness) {
    case "key-missing":
      return "请先在设置中保存所选服务商的 API Key。";
    case "endpoint-unconfirmed":
      return "请先在设置中确认模型服务端点后再提问。";
    case "unknown":
      return "正在读取模型配置，请稍后重试。";
    case "ready":
      return "";
    default:
      return "请先在设置中完成模型配置后再提问。";
  }
}

async function resolveReadiness(): Promise<AiReadiness> {
  try {
    const config = await aiConfigGet();
    if (!config.providerId || !config.modelId) return "not-configured";
    if (!config.configuredProviders.includes(config.providerId)) {
      return "key-missing";
    }
    let endpoint;
    try {
      endpoint = await aiEndpointGet(true);
    } catch {
      return "not-configured";
    }
    if (!endpoint.confirmed) return "endpoint-unconfirmed";
    return "ready";
  } catch {
    // 读取本地配置失败时按未配置处理：入口保持克制，点击给出引导。
    return "not-configured";
  }
}

export interface UseAiReadinessResult {
  readiness: AiReadiness;
  ready: boolean;
  /** 重新读取本地就绪状态；配置保存或文档切换后调用。 */
  check: () => Promise<AiReadiness>;
}

/**
 * 可选自动检查：`enabled` 为 false 时不执行任何 IPC（供未持有共享
 * controller 的兜底实例避免重复读取）。
 */
export function useAiReadiness(enabled = true): UseAiReadinessResult {
  const [readiness, setReadiness] = useState<AiReadiness>("unknown");
  const mounted = useRef(true);
  const sequence = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current += 1;
    };
  }, []);

  const check = useCallback(async (): Promise<AiReadiness> => {
    const run = sequence.current + 1;
    sequence.current = run;
    const result = await resolveReadiness();
    if (mounted.current && sequence.current === run) {
      setReadiness(result);
    }
    return result;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void check();
    const onConfigChanged = () => {
      void check();
    };
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => {
      window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onConfigChanged);
    };
  }, [enabled, check]);

  return { readiness, ready: readiness === "ready", check };
}

export default useAiReadiness;
