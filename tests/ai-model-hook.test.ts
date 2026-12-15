import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiConfigView, AiProvider } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  aiCatalog: vi.fn(),
  aiCatalogRefresh: vi.fn(),
  aiEndpointGet: vi.fn(),
  aiEndpointConfirm: vi.fn(),
  aiConfigGet: vi.fn(),
  aiConfigSet: vi.fn(),
  aiKeySet: vi.fn(),
  aiKeyClear: vi.fn(),
  aiModelTest: vi.fn(),
}));

import * as commands from "../src/api/commands";
import { useAiModel } from "../src/features/settings/useAiModel";

const CATALOG: AiProvider[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    models: [
      { id: "deepseek-chat", label: "deepseek-chat" },
      { id: "deepseek-reasoner", label: "deepseek-reasoner" },
    ],
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    models: [
      { id: "claude-opus-5-5", label: "claude-opus-5-5" },
      { id: "claude-sonnet-5-5", label: "claude-sonnet-5-5" },
    ],
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
];

const CONFIGURED: AiConfigView = {
  providerId: "deepseek",
  modelId: "deepseek-chat",
  configuredProviders: ["deepseek"],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(commands.aiCatalog).mockResolvedValue({ providers: CATALOG, fetchedAt: 1, stale: false });
  vi.mocked(commands.aiCatalogRefresh).mockResolvedValue({ providers: CATALOG, fetchedAt: 2, stale: false });
  vi.mocked(commands.aiEndpointGet).mockImplementation(async () => {
    const [providerId, modelId] = vi.mocked(commands.aiConfigSet).mock.lastCall ?? ["deepseek", "deepseek-chat"];
    return { providerId, modelId, providerName: providerId, endpoint: "https://example.com/v1/", confirmed: true };
  });
  vi.mocked(commands.aiEndpointConfirm).mockResolvedValue(undefined);
  vi.mocked(commands.aiConfigGet).mockResolvedValue({
    providerId: null,
    modelId: null,
    configuredProviders: [],
  });
  vi.mocked(commands.aiConfigSet).mockResolvedValue(undefined);
  vi.mocked(commands.aiKeySet).mockResolvedValue({ persistence: "system" });
  vi.mocked(commands.aiKeyClear).mockResolvedValue(undefined);
  vi.mocked(commands.aiModelTest).mockResolvedValue({ latencyMs: 123 });
});

describe("useAiModel — loading", () => {
  it("loads the catalog and config in parallel and reflects the saved state", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());

    expect(result.current.loadStatus).toBe("loading");
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    expect(result.current.providers).toHaveLength(2);
    expect(result.current.providerId).toBe("deepseek");
    expect(result.current.modelId).toBe("deepseek-chat");
    expect(result.current.keySaved).toBe(true);
    expect(commands.aiCatalog).toHaveBeenCalledTimes(1);
    expect(commands.aiConfigGet).toHaveBeenCalledTimes(1);
  });

  it("retries after a load failure", async () => {
    vi.mocked(commands.aiCatalog).mockRejectedValueOnce({
      code: "AI_REQUEST_FAILED",
      message: "boom",
    });
    const { result } = renderHook(() => useAiModel());

    await waitFor(() => expect(result.current.loadStatus).toBe("error"));
    expect(result.current.loadError).toContain("boom");

    await act(async () => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    expect(commands.aiCatalog).toHaveBeenCalledTimes(2);
  });
});

describe("useAiModel — catalog refresh", () => {
  it("does not refresh a fresh cache", async () => {
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    expect(commands.aiCatalogRefresh).not.toHaveBeenCalled();
  });

  it("updates stale cache after background refresh and rereads configuration without writing it", async () => {
    let finish!: (value: { providers: AiProvider[]; fetchedAt: number; stale: boolean }) => void;
    vi.mocked(commands.aiCatalog).mockResolvedValueOnce({ providers: CATALOG, fetchedAt: 1, stale: true });
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    vi.mocked(commands.aiCatalogRefresh).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.refreshing).toBe(true));
    expect(result.current.providers).toEqual(CATALOG);
    await act(async () => finish({ providers: [CATALOG[0]], fetchedAt: 2, stale: false }));
    await waitFor(() => expect(result.current.refreshing).toBe(false));
    expect(result.current.providers).toEqual([CATALOG[0]]);
    expect(result.current.modelId).toBe("deepseek-chat");
    expect(commands.aiConfigGet).toHaveBeenCalledTimes(2);
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("explicitly refreshes models without overwriting the saved selection", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    vi.mocked(commands.aiCatalogRefresh).mockResolvedValueOnce({ providers: [{ ...CATALOG[0], models: [] }], fetchedAt: 2, stale: false });
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    act(() => result.current.refreshModels());
    await waitFor(() => expect(result.current.providers[0].models).toEqual([]));
    expect(result.current.providerId).toBe("deepseek");
    expect(result.current.modelId).toBe("deepseek-chat");
    expect(commands.aiConfigGet).toHaveBeenCalledTimes(2);
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("prevents concurrent refreshes while checking the endpoint", async () => {
    let finish!: (value: Awaited<ReturnType<typeof commands.aiEndpointGet>>) => void;
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    vi.mocked(commands.aiEndpointGet).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    act(() => { result.current.refreshModels(); result.current.refreshModels(); });
    await waitFor(() => expect(commands.aiEndpointGet).toHaveBeenCalledTimes(1));
    expect(result.current.refreshing).toBe(true);
    await act(async () => finish({ providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://example.com/", confirmed: true }));
    await waitFor(() => expect(result.current.refreshing).toBe(false));
    expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1);
  });

  it("recovers from an empty-cache refresh failure with retry", async () => {
    vi.mocked(commands.aiCatalog).mockResolvedValue({ providers: [], fetchedAt: null, stale: true });
    vi.mocked(commands.aiCatalogRefresh).mockRejectedValueOnce({ code: "AI_CATALOG_FAILED", message: "offline" });
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("error"));
    await act(async () => { result.current.retry(); });
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    expect(result.current.providers).toEqual(CATALOG);
    expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(2);
  });
  it("refreshes a missing cache automatically and keeps an existing cache offline", async () => {
    vi.mocked(commands.aiCatalog).mockResolvedValueOnce({ providers: [], fetchedAt: null, stale: true });
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.providers).toHaveLength(2);
  });

  it("retains cached data and reports an explicit refresh failure", async () => {
    vi.mocked(commands.aiCatalogRefresh).mockRejectedValueOnce({ code: "AI_CATALOG_FAILED", message: "failed" });
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    act(() => result.current.refreshModels());
    await waitFor(() => expect(result.current.refreshError).toContain("模型目录获取失败"));
    expect(result.current.providers).toHaveLength(2);
  });

  it("uses stale cache during background refresh and preserves configuration", async () => {
    vi.mocked(commands.aiCatalog).mockResolvedValueOnce({ providers: CATALOG, fetchedAt: 1, stale: true });
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    vi.mocked(commands.aiCatalogRefresh).mockRejectedValueOnce({ code: "AI_CATALOG_FAILED", message: "offline" });
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.refreshing).toBe(false));
    expect(result.current.providers).toHaveLength(2);
    expect(result.current.providerId).toBe("deepseek");
    expect(result.current.modelId).toBe("deepseek-chat");
    expect(result.current.refreshError).toBeNull();
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("coalesces repeated explicit refreshes", async () => {
    let finish: (value: {providers: AiProvider[]; fetchedAt: number; stale: boolean}) => void = () => {};
    vi.mocked(commands.aiCatalogRefresh).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    act(() => { result.current.refreshModels(); result.current.refreshModels(); });
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1));
    await act(async () => { finish({ providers: CATALOG, fetchedAt: 2, stale: false }); });
    await waitFor(() => expect(result.current.refreshing).toBe(false));
  });

  it("requires confirmation before sending a test request", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    vi.mocked(commands.aiEndpointGet).mockResolvedValueOnce({ providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://example.com/v1/", confirmed: false });
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));
    act(() => result.current.test());
    await waitFor(() => expect(result.current.endpointPending).not.toBeNull());
    expect(commands.aiModelTest).not.toHaveBeenCalled();
    act(() => result.current.cancelEndpoint());
    expect(commands.aiModelTest).not.toHaveBeenCalled();
  });
});

describe("useAiModel — serialized saves", () => {
  it("keeps the last selection when switching quickly", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue({
      providerId: "deepseek",
      modelId: "deepseek-chat",
      configuredProviders: [],
    });
    // 第一次保存挂起,第二次才完成:最终落盘必须是最后一次选择。
    let resolveFirst: (value: void) => void = () => {};
    vi.mocked(commands.aiConfigSet)
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValue(undefined);

    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    // 快速切换:第一次保存挂起,期间连续两次新选择;队列必须最终落盘
    // 最后一次选择。waitFor 给出微任务边界,让队列逐项推进。
    await act(async () => {
      result.current.selectProvider("anthropic");
    });
    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      result.current.saveModel("claude-opus-5-5");
      result.current.selectProvider("deepseek");
    });

    // 界面立即反映最后一次选择(交互跟手),不等待队列。
    expect(result.current.providerId).toBe("deepseek");
    expect(result.current.modelId).toBe("deepseek-chat");

    await act(async () => {
      resolveFirst();
    });
    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalledTimes(2);
    });
    // 两次调用:第一次 anthropic(claude-opus-5-5),第二次 deepseek(deepseek-chat)。
    expect(vi.mocked(commands.aiConfigSet)).toHaveBeenNthCalledWith(
      1,
      "anthropic",
      "claude-opus-5-5",
    );
    expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
      "deepseek",
      "deepseek-chat",
    );
  });

  it("switching providers resets the model to the first preset", async () => {
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    await act(async () => {
      result.current.selectProvider("anthropic");
    });
    expect(result.current.providerId).toBe("anthropic");
    expect(result.current.modelId).toBe("claude-opus-5-5");

    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
        "anthropic",
        "claude-opus-5-5",
      );
    });
  });

  it("rejects invalid model input and keeps the current selection", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    let accepted = false;
    act(() => {
      accepted = result.current.saveModel("");
    });
    expect(accepted).toBe(false);
    expect(result.current.modelId).toBe("deepseek-chat");
    expect(vi.mocked(commands.aiConfigSet)).not.toHaveBeenCalled();
  });
});

describe("useAiModel — key and test state", () => {
  it("marks the key saved and clears it", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    await act(() => result.current.saveKey(" sk-1 "));
    expect(result.current.keySaved).toBe(true);
    expect(result.current.sessionOnly).toBe(false);
    expect(vi.mocked(commands.aiKeySet)).toHaveBeenCalledWith(
      "deepseek",
      "sk-1",
    );

    await act(() => result.current.clearKey());
    expect(result.current.keySaved).toBe(false);
    expect(vi.mocked(commands.aiKeyClear)).toHaveBeenCalledWith("deepseek");
  });

  it("reports session-only fallback", async () => {
    vi.mocked(commands.aiKeySet).mockResolvedValue({ persistence: "sessionOnly" });
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    await act(() => result.current.saveKey("sk-1"));
    expect(result.current.sessionOnly).toBe(true);
    expect(result.current.keySaved).toBe(true);
  });

  it("runs a test only when explicitly invoked", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    // 加载与选择都不触发测试。
    await act(async () => {
      result.current.selectProvider("anthropic");
    });
    expect(vi.mocked(commands.aiModelTest)).not.toHaveBeenCalled();

    await act(async () => {
      result.current.test();
    });
    await waitFor(() => expect(result.current.testStatus).toBe("ok"));
    expect(result.current.testMessage).toBe("连接成功 · 123 ms");
    expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(1);
  });

  it("ignores repeated test clicks while one is in flight", async () => {
    let resolveTest: (value: { latencyMs: number }) => void = () => {};
    vi.mocked(commands.aiModelTest).mockImplementationOnce(
      () =>
        new Promise<{ latencyMs: number }>((resolve) => {
          resolveTest = resolve;
        }),
    );
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    await act(async () => {
      result.current.test();
    });
    await act(async () => {
      result.current.test();
    });
    expect(result.current.testStatus).toBe("testing");
    expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveTest({ latencyMs: 12 });
    });
    await waitFor(() => expect(result.current.testStatus).toBe("ok"));
  });

  it("surfaces readable failures and resets on config change", async () => {
    vi.mocked(commands.aiModelTest).mockRejectedValue({
      code: "AI_AUTH_FAILED",
      message: "密钥无效或已过期，请检查后重试。",
    });
    vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
    const { result } = renderHook(() => useAiModel());
    await waitFor(() => expect(result.current.loadStatus).toBe("ready"));

    await act(async () => {
      result.current.test();
    });
    await waitFor(() => expect(result.current.testStatus).toBe("failed"));
    expect(result.current.testMessage).toContain("密钥无效");

    await act(async () => {
      result.current.selectProvider("anthropic");
    });
    expect(result.current.testStatus).toBe("idle");
    expect(result.current.testMessage).toBeNull();
  });
});