import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api/commands", () => ({
  aiConfigGet: vi.fn(),
  aiEndpointGet: vi.fn(),
  aiCatalogRefresh: vi.fn(),
  aiCatalog: vi.fn(),
}));

import * as commands from "../src/api/commands";
import {
  announceAiConfigChanged,
  useAiReadiness,
} from "../src/features/chat/useAiReadiness";

const aiConfigGet = vi.mocked(commands.aiConfigGet);
const aiEndpointGet = vi.mocked(commands.aiEndpointGet);

function readyConfig() {
  aiConfigGet.mockResolvedValue({
    providerId: "sample",
    modelId: "model",
    configuredProviders: ["sample"],
  });
  aiEndpointGet.mockResolvedValue({
    providerId: "sample",
    providerName: "Sample",
    modelId: "model",
    endpoint: "https://example.com/v1/",
    confirmed: true,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useAiReadiness", () => {
  it("reports ready using only local config and endpoint reads", async () => {
    readyConfig();
    const { result } = renderHook(() => useAiReadiness());

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.readiness).toBe("ready");
    expect(aiConfigGet).toHaveBeenCalled();
    expect(aiEndpointGet).toHaveBeenCalledWith(true);
    expect(commands.aiCatalogRefresh).not.toHaveBeenCalled();
    expect(commands.aiCatalog).not.toHaveBeenCalled();
  });

  it("distinguishes missing configuration, missing key and unconfirmed endpoint", async () => {
    aiConfigGet.mockResolvedValue({
      providerId: null,
      modelId: null,
      configuredProviders: [],
    });
    const { result, rerender } = renderHook(() => useAiReadiness());
    await waitFor(() => expect(result.current.readiness).toBe("not-configured"));
    expect(aiEndpointGet).not.toHaveBeenCalled();

    aiConfigGet.mockResolvedValue({
      providerId: "sample",
      modelId: "model",
      configuredProviders: [],
    });
    rerender();
    await act(async () => {
      await result.current.check();
    });
    expect(result.current.readiness).toBe("key-missing");
    expect(aiEndpointGet).not.toHaveBeenCalled();

    aiConfigGet.mockResolvedValue({
      providerId: "sample",
      modelId: "model",
      configuredProviders: ["sample"],
    });
    aiEndpointGet.mockResolvedValue({
      providerId: "sample",
      providerName: "Sample",
      modelId: "model",
      endpoint: "https://example.com/v1/",
      confirmed: false,
    });
    await act(async () => {
      await result.current.check();
    });
    expect(result.current.readiness).toBe("endpoint-unconfirmed");
  });

  it("does not perform any read when disabled", () => {
    readyConfig();
    renderHook(() => useAiReadiness(false));
    expect(aiConfigGet).not.toHaveBeenCalled();
    expect(aiEndpointGet).not.toHaveBeenCalled();
  });

  it("refreshes local readiness after configuration changes without network", async () => {
    aiConfigGet.mockResolvedValue({
      providerId: null,
      modelId: null,
      configuredProviders: [],
    });
    const { result } = renderHook(() => useAiReadiness());
    await waitFor(() => expect(result.current.readiness).toBe("not-configured"));

    readyConfig();
    act(() => {
      announceAiConfigChanged();
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(commands.aiCatalogRefresh).not.toHaveBeenCalled();
  });
});
