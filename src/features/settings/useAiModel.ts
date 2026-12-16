// 模型配置的数据层:目录与配置并行加载、串行化保存(最后一次选择生效)、
// 密钥状态与连接测试状态。测试仅由显式调用触发;任何配置或密钥变化
// 都会复位测试结果,绝不自动联网(设计 D6)。

import { useCallback, useEffect, useRef, useState } from "react";
import {
  aiCatalog,
  aiCatalogRefresh,
  aiConfigGet,
  aiEndpointGet,
  aiEndpointConfirm,
  aiConfigSet,
  aiKeyClear,
  aiKeySet,
  aiModelTest,
} from "../../api/commands";
import { errorMessage, isAppError } from "../../lib/errors";
import type { AiEndpointView, AiProvider } from "../../types/ipc";
import { announceAiConfigChanged } from "../chat/useAiReadiness";
import { aiErrorMessage, normalizeApiKeyInput, normalizeModelIdInput } from "./aiModel";

export type AiLoadStatus = "loading" | "ready" | "error";
export type AiTestStatus = "idle" | "testing" | "ok" | "failed";

interface ConfigTarget {
  providerId: string;
  modelId: string;
}

export interface AiModelContextValue {
  /** 目录(非敏感元数据)。 */
  providers: AiProvider[];
  loadStatus: AiLoadStatus;
  loadError: string | null;
  retry: () => void;
  refreshing: boolean;
  refreshError: string | null;
  refreshModels: () => void;
  configuredProviders: string[];
  endpointPending: AiEndpointView | null;
  endpointForModel: boolean;
  confirmEndpoint: () => void;
  cancelEndpoint: () => void;
  /** 当前生效配置;加载完成前为 null。 */
  providerId: string | null;
  modelId: string | null;
  /** 当前服务商是否已保存密钥。 */
  keySaved: boolean;
  /** 密钥仅本次会话可用(写入 keyring 失败);常驻提示。 */
  sessionOnly: boolean;
  /** 保存配置失败的提示;本次会话内的选择仍生效。 */
  saveError: string | null;
  /** 切换服务商:模型重置为该服务商首个预设并立即保存。 */
  selectProvider: (id: string) => void;
  /** 保存模型(预设或自定义);非法返回 false,面板保持原选择。 */
  saveModel: (id: string) => boolean;
  /** 保存密钥;成功后由面板清空输入框。 */
  saveKey: (secret: string) => Promise<boolean>;
  /** 清除当前服务商的密钥(幂等)。 */
  clearKey: () => Promise<void>;
  /** 连接测试:显式调用才联网;进行中重复调用被忽略。 */
  test: () => void;
  testStatus: AiTestStatus;
  testMessage: string | null;
}

function feedback(error: unknown): string {
  const code = isAppError(error) ? error.code : null;
  if (code === "AI_REQUEST_FAILED" && isAppError(error) && error.message)
    return error.message;
  if (code) {
    const local = aiErrorMessage(code);
    if (local) return local;
  }
  const message = errorMessage(error);
  // 后端 message 优先于通用兜底;未知文案时用通用提示。
  return message && message !== "操作失败，请稍后重试。"
    ? message
    : "操作失败，请稍后重试。";
}

export function useAiModel(): AiModelContextValue {
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [loadStatus, setLoadStatus] = useState<AiLoadStatus>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [endpointPending, setEndpointPending] = useState<AiEndpointView | null>(null);
  const [endpointForModel, setEndpointForModel] = useState(true);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [configuredProviders, setConfiguredProviders] = useState<string[]>([]);
  const [sessionOnly, setSessionOnly] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<AiTestStatus>("idle");
  const [testMessage, setTestMessage] = useState<string | null>(null);

  // 保存队列:Promise 链串行;只读取最新目标,旧响应不覆盖新状态。
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const desired = useRef<ConfigTarget | null>(null);
  const persisted = useRef<ConfigTarget | null>(null);
  const mounted = useRef(true);
  const refreshInFlight = useRef(false);
  const refreshPreparing = useRef(false);
  const providerCount = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async (explicit: boolean) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    if (explicit) setRefreshError(null);
    try {
      const catalog = await aiCatalogRefresh();
      const view = await aiConfigGet();
      if (!mounted.current) return;
      providerCount.current = catalog.providers.length;
      setProviders(catalog.providers);
      setConfiguredProviders(view.configuredProviders);
      // 保留用户刷新期间的交互，避免旧配置覆盖新选择。
      if (!desired.current && !persisted.current && view.providerId && view.modelId) {
        const target = { providerId: view.providerId, modelId: view.modelId };
        persisted.current = target;
        setProviderId(target.providerId);
        setModelId(target.modelId);
      }
      setLoadStatus("ready");
      setLoadError(null);
      setRefreshError(null);
    } catch (error) {
      if (!mounted.current) return;
      if (providerCount.current === 0) {
        setLoadStatus("error");
        setLoadError(feedback(error));
      } else if (explicit) {
        setRefreshError(feedback(error));
      }
    } finally {
      refreshInFlight.current = false;
      if (mounted.current) setRefreshing(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoadStatus("loading");
    setLoadError(null);
    try {
      const [catalog, view] = await Promise.all([aiCatalog(), aiConfigGet()]);
      if (!mounted.current) return;
      providerCount.current = catalog.providers.length;
      setProviders(catalog.providers);
      setConfiguredProviders(view.configuredProviders);
      const target: ConfigTarget | null =
        view.providerId && view.modelId
          ? { providerId: view.providerId, modelId: view.modelId }
          : null;
      setProviderId(target?.providerId ?? null);
      setModelId(target?.modelId ?? null);
      persisted.current = target;
      desired.current = null;
      setLoadStatus(
        catalog.providers.length === 0 && catalog.stale ? "loading" : "ready",
      );
      if (catalog.stale) void refresh(false);
    } catch (error) {
      if (!mounted.current) return;
      setLoadStatus("error");
      setLoadError(feedback(error));
    }
  }, [refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  /** 串行入队一次配置保存;UI 状态即时更新(交互跟手)。 */
  const enqueueConfigSave = useCallback((target: ConfigTarget) => {
    const next: ConfigTarget = { ...target };
    desired.current = next;
    saveQueue.current = saveQueue.current.then(async () => {
      const latest = desired.current;
      if (!latest || !mounted.current) return;
      const saved = persisted.current;
      if (
        saved &&
        saved.providerId === latest.providerId &&
        saved.modelId === latest.modelId
      ) {
        return; // 与已落盘配置一致,跳过冗余写入
      }
      try {
        await aiConfigSet(latest.providerId, latest.modelId);
        persisted.current = latest;
        announceAiConfigChanged();
        if (mounted.current) setSaveError(null);
      } catch (error) {
        if (mounted.current) setSaveError(feedback(error));
      }
    });
  }, []);

  /** 配置变化使测试结果失效(不自动重测)。 */
  const invalidateTest = useCallback(() => {
    setTestStatus("idle");
    setTestMessage(null);
    setEndpointPending(null);
  }, []);

  const selectProvider = useCallback(
    (id: string) => {
      const provider = providers.find((entry) => entry.id === id);
      if (!provider) return;
      const firstModel = provider.models[0]?.id;
      if (!firstModel) return;
      setProviderId(id);
      setModelId(firstModel);
      setSessionOnly(false);
      invalidateTest();
      enqueueConfigSave({ providerId: id, modelId: firstModel });
    },
    [providers, enqueueConfigSave, invalidateTest],
  );

  const saveModel = useCallback(
    (id: string): boolean => {
      const normalized = normalizeModelIdInput(id);
      if (!normalized) return false;
      if (providerId === null) return false;
      setModelId(normalized);
      invalidateTest();
      enqueueConfigSave({ providerId, modelId: normalized });
      return true;
    },
    [providerId, enqueueConfigSave, invalidateTest],
  );

  const saveKey = useCallback(
    async (secret: string): Promise<boolean> => {
      const normalized = normalizeApiKeyInput(secret);
      if (!normalized) {
        setSaveError("密钥格式不合法，请检查后重试。");
        return false;
      }
      if (providerId === null) return false;
      try {
        const result = await aiKeySet(providerId, normalized);
        announceAiConfigChanged();
        if (!mounted.current) return true;
        setConfiguredProviders((previous) =>
          previous.includes(providerId) ? previous : [...previous, providerId],
        );
        setSessionOnly(result.persistence === "sessionOnly");
        invalidateTest();
        setSaveError(null);
        return true;
      } catch (error) {
        if (mounted.current) setSaveError(feedback(error));
        return false;
      }
    },
    [providerId, invalidateTest],
  );

  const clearKey = useCallback(async () => {
    if (providerId === null) return;
    try {
      await aiKeyClear(providerId);
    } catch {
      // 删除幂等;即使 IPC 失败,本地状态仍复位,下次重试再看后端。
    }
    announceAiConfigChanged();
    if (!mounted.current) return;
    setConfiguredProviders((previous) => previous.filter((id) => id !== providerId));
    setSessionOnly(false);
    invalidateTest();
  }, [providerId, invalidateTest]);

  const test = useCallback(() => {
    if (testStatus === "testing") return; // 进行中不重复触发
    setTestStatus("testing");
    setTestMessage(null);
    void (async () => {
      try {
        await saveQueue.current;
        const target = await aiEndpointGet(true);
        if (!mounted.current) return;
        const expected = desired.current ?? persisted.current;
        if (
          !expected ||
          target.providerId !== expected.providerId ||
          target.modelId !== expected.modelId
        ) {
          throw new Error("模型配置尚未保存，请重试。");
        }
        if (!target.confirmed) {
          setEndpointForModel(true);
          setEndpointPending(target);
          setTestStatus("idle");
          return;
        }
        const result = await aiModelTest();
        if (!mounted.current) return;
        setTestStatus("ok");
        setTestMessage(`连接成功 · ${result.latencyMs} ms`);
      } catch (error) {
        if (!mounted.current) return;
        setTestStatus("failed");
        setTestMessage(feedback(error));
      }
    })();
  }, [testStatus]);

  const refreshModels = useCallback(() => {
    if (refreshPreparing.current || refreshInFlight.current) return;
    refreshPreparing.current = true;
    setRefreshing(true);
    setRefreshError(null);
    void (async () => {
      try {
        if (providerId && configuredProviders.includes(providerId)) {
          await saveQueue.current;
          const target = await aiEndpointGet(false);
          if (!mounted.current) return;
          if (target.providerId !== providerId)
            throw new Error("模型配置尚未保存，请重试。");
          if (!target.confirmed) {
            setEndpointForModel(false);
            setEndpointPending(target);
            return;
          }
        }
        await refresh(true);
      } catch (error) {
        if (mounted.current) setRefreshError(feedback(error));
      } finally {
        refreshPreparing.current = false;
        if (mounted.current) setRefreshing(false);
      }
    })();
  }, [providerId, configuredProviders, refresh]);

  const confirmEndpoint = useCallback(() => {
    const target = endpointPending;
    if (!target || testStatus === "testing") return;
    setEndpointPending(null);
    setTestStatus("testing");
    void (async () => {
      try {
        await aiEndpointConfirm(endpointForModel, target);
        announceAiConfigChanged();
        if (!endpointForModel) {
          setTestStatus("idle");
          await refresh(true);
          return;
        }
        const result = await aiModelTest();
        if (mounted.current) {
          setTestStatus("ok");
          setTestMessage(`连接成功 · ${result.latencyMs} ms`);
        }
      } catch (error) {
        if (mounted.current) {
          setTestStatus("failed");
          setTestMessage(feedback(error));
        }
      }
    })();
  }, [endpointPending, endpointForModel, testStatus, refresh]);

  const cancelEndpoint = useCallback(() => setEndpointPending(null), []);

  return {
    providers,
    loadStatus,
    loadError,
    retry: load,
    refreshing,
    refreshError,
    refreshModels,
    configuredProviders,
    endpointPending,
    endpointForModel,
    confirmEndpoint,
    cancelEndpoint,
    providerId,
    modelId,
    keySaved: providerId !== null && configuredProviders.includes(providerId),
    sessionOnly,
    saveError,
    selectProvider,
    saveModel,
    saveKey,
    clearKey,
    test,
    testStatus,
    testMessage,
  };
}
