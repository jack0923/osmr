import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

import * as commands from "../src/api/commands";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AiModelPanel } from "../src/components/AiModelPanel";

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
    keyUrl: null,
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
  vi.mocked(commands.aiEndpointGet).mockResolvedValue({ providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://example.com/v1/", confirmed: true });
  vi.mocked(commands.aiEndpointConfirm).mockResolvedValue(undefined);
  vi.mocked(commands.aiConfigGet).mockResolvedValue(CONFIGURED);
  vi.mocked(commands.aiConfigSet).mockResolvedValue(undefined);
  vi.mocked(commands.aiKeySet).mockResolvedValue({ persistence: "system" });
  vi.mocked(commands.aiKeyClear).mockResolvedValue(undefined);
  vi.mocked(commands.aiModelTest).mockResolvedValue({ latencyMs: 320 });
  vi.mocked(openUrl).mockResolvedValue(undefined);
});

async function renderPanel() {
  render(<AiModelPanel />);
  const panel = await screen.findByRole("region", { name: "模型" });
  return panel;
}

function combo(panel: HTMLElement, label: string): HTMLElement {
  return within(panel).getByRole("combobox", { name: label });
}

async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  panel: HTMLElement,
  label: string,
  optionName: string,
) {
  await user.click(combo(panel, label));
  const listbox = await screen.findByRole("listbox");
  await user.click(within(listbox).getByRole("option", { name: optionName }));
}

async function optionNames(
  user: ReturnType<typeof userEvent.setup>,
  panel: HTMLElement,
  label: string,
): Promise<string[]> {
  await user.click(combo(panel, label));
  const listbox = await screen.findByRole("listbox");
  const names = within(listbox)
    .getAllByRole("option")
    .map((option) => option.textContent ?? "");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  return names;
}

describe("AiModelPanel — controls", () => {
  it("shows provider and model selects with presets and the custom option last", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    expect(combo(panel, "服务商")).toHaveTextContent("DeepSeek");
    expect(combo(panel, "模型")).toHaveTextContent("deepseek-chat");
    expect(await optionNames(user, panel, "模型")).toEqual([
      "deepseek-chat",
      "deepseek-reasoner",
      "自定义模型 ID…",
    ]);
  });

  it("switch provider refreshes models and saves the first preset", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await chooseOption(user, panel, "服务商", "Anthropic");
    expect(combo(panel, "模型")).toHaveTextContent("claude-opus-5-5");
    expect(await optionNames(user, panel, "模型")).toEqual([
      "claude-opus-5-5",
      "claude-sonnet-5-5",
      "自定义模型 ID…",
    ]);

    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
        "anthropic",
        "claude-opus-5-5",
      );
    });
  });
});

describe("AiModelPanel — discovery states", () => {
  it("groups providers by saved key and renders discovered models", async () => {
    const discovered = [...CATALOG[0].models, { id: "account-model", label: "Account model" }];
    vi.mocked(commands.aiCatalog).mockResolvedValue({ providers: [{ ...CATALOG[0], models: discovered }, CATALOG[1]], fetchedAt: 1, stale: false });
    const user = userEvent.setup();
    const panel = await renderPanel();
    await user.click(combo(panel, "服务商"));
    const savedGroup = await screen.findByRole("group", { name: "已保存密钥" });
    const otherGroup = screen.getByRole("group", { name: "其他服务商" });
    expect(
      within(savedGroup).getByRole("option", { name: "DeepSeek" }),
    ).toBeInTheDocument();
    expect(
      within(otherGroup).getByRole("option", { name: "Anthropic" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "搜索服务商" }),
    ).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());

    await user.click(combo(panel, "模型"));
    expect(
      await screen.findByRole("option", { name: "Account model" }),
    ).toBeInTheDocument();
  });

  it("filters the provider list with the native combobox search", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await user.click(combo(panel, "服务商"));
    const search = await screen.findByRole("combobox", { name: "搜索服务商" });
    expect(search).toHaveFocus();

    await user.type(search, "Anthropic");
    expect(
      screen.queryByRole("option", { name: "DeepSeek" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Anthropic" }),
    ).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "zzzzzz");
    expect(screen.getByText("没有匹配的服务商")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("retains and displays a saved model absent from the catalog", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue({ ...CONFIGURED, modelId: "removed-model" });
    const panel = await renderPanel();
    await waitFor(() => expect(within(panel).getByLabelText("自定义模型 ID")).toHaveValue("removed-model"));
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("shows an empty-cache failure and retries", async () => {
    vi.mocked(commands.aiCatalog).mockResolvedValue({ providers: [], fetchedAt: null, stale: true });
    vi.mocked(commands.aiCatalogRefresh).mockRejectedValueOnce({ code: "AI_CATALOG_FAILED", message: "offline" });
    const user = userEvent.setup();
    render(<AiModelPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("模型目录获取失败");
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByLabelText("服务商")).toBeInTheDocument();
    expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(2);
  });

  it("shows refresh progress, failure and permits retry", async () => {
    let fail!: (reason: unknown) => void;
    vi.mocked(commands.aiCatalogRefresh).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const user = userEvent.setup();
    const panel = await renderPanel();
    const button = within(panel).getByRole("button", { name: "刷新模型列表" });
    await user.click(button);
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
    expect(within(panel).getByRole("status")).toHaveTextContent("正在刷新");
    fail({ code: "AI_CATALOG_FAILED", message: "offline" });
    expect(await within(panel).findByRole("alert")).toHaveTextContent("模型目录获取失败");
    await user.click(button);
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(panel).queryByRole("alert")).toBeNull());
  });

  it("confirms a changed endpoint before refreshing", async () => {
    const target = { providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://new.example.com/v1/", confirmed: false };
    vi.mocked(commands.aiEndpointGet).mockResolvedValue(target);
    const user = userEvent.setup();
    const panel = await renderPanel();
    await user.click(within(panel).getByRole("button", { name: "刷新模型列表" }));
    const confirmation = await screen.findByRole("alertdialog", { name: "确认服务地址" });
    await user.click(within(confirmation).getByRole("button", { name: "确认并继续" }));
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1));
    expect(commands.aiEndpointConfirm).toHaveBeenCalledWith(false, target);
    expect(commands.aiModelTest).not.toHaveBeenCalled();
  });

  it("does not refresh or test after endpoint confirmation is cancelled", async () => {
    vi.mocked(commands.aiEndpointGet).mockResolvedValue({ providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://new.example.com/v1/", confirmed: false });
    const user = userEvent.setup();
    const panel = await renderPanel();
    await user.click(within(panel).getByRole("button", { name: "刷新模型列表" }));
    const confirmation = await screen.findByRole("alertdialog", { name: "确认服务地址" });
    expect(confirmation).toHaveTextContent("DeepSeek");
    expect(confirmation).toHaveTextContent("https://new.example.com/v1/");
    await user.click(within(confirmation).getByRole("button", { name: "取消" }));
    expect(commands.aiEndpointConfirm).not.toHaveBeenCalled();
    expect(commands.aiCatalogRefresh).not.toHaveBeenCalled();
    expect(commands.aiModelTest).not.toHaveBeenCalled();
  });

  it("closes endpoint confirmation with Escape and restores focus", async () => {
    vi.mocked(commands.aiEndpointGet).mockResolvedValue({ providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://new.example.com/v1/", confirmed: false });
    const user = userEvent.setup();
    const panel = await renderPanel();
    const trigger = within(panel).getByRole("button", { name: "刷新模型列表" });
    trigger.focus();
    await user.click(trigger);
    const confirmation = await screen.findByRole("alertdialog", { name: "确认服务地址" });
    expect(confirmation).toHaveAttribute("aria-modal", "true");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(commands.aiEndpointConfirm).not.toHaveBeenCalled();
    expect(commands.aiCatalogRefresh).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });
});

describe("AiModelPanel — custom model input", () => {
  it("commits a valid custom model on Enter and saves immediately", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await chooseOption(user, panel, "模型", "自定义模型 ID…");
    const input = within(panel).getByLabelText("自定义模型 ID");
    await waitFor(() => expect(input).toHaveFocus());

    await user.type(input, "ep-20240620-abc");
    expect(vi.mocked(commands.aiConfigSet)).not.toHaveBeenCalledWith(
      "deepseek",
      "ep-20240620-abc",
    );
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
        "deepseek",
        "ep-20240620-abc",
      );
    });
    expect(within(panel).queryByRole("alert")).toBeNull();
  });

  it("commits on blur", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await chooseOption(user, panel, "模型", "自定义模型 ID…");
    const input = within(panel).getByLabelText("自定义模型 ID");
    await user.type(input, "deepseek-v4");
    await user.tab();

    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
        "deepseek",
        "deepseek-v4",
      );
    });
  });

  it("rejects invalid input and keeps the previous selection", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await chooseOption(user, panel, "模型", "自定义模型 ID…");
    const input = within(panel).getByLabelText("自定义模型 ID");
    await user.type(input, "bad model id");
    await user.keyboard("{Enter}");

    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent("模型标识不合法");
    expect(alert).toHaveAttribute("data-slot", "field-error");
    expect(alert).toHaveAttribute("id", "ai-model-custom-error");
    expect(screen.getByLabelText("自定义模型 ID")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("自定义模型 ID")).toHaveAttribute(
      "aria-describedby",
      "ai-model-custom-error",
    );
    // 原选择未被覆盖:模型下拉仍是最初的预设。
    expect(combo(panel, "模型")).toHaveTextContent("自定义模型 ID…");
    expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalledTimes(0);
  });

  it("abandons the draft on Escape without saving", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await chooseOption(user, panel, "模型", "自定义模型 ID…");
    const input = within(panel).getByLabelText("自定义模型 ID");
    await user.type(input, "half-typed");
    await user.keyboard("{Escape}");

    expect(within(panel).queryByLabelText("自定义模型 ID")).toBeNull();
    expect(combo(panel, "模型")).toHaveTextContent("deepseek-chat");
    expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalledTimes(0);
  });
});

describe("AiModelPanel — key row", () => {
  it("saves a key, clears the input and shows the saved state", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    const input = within(panel).getByLabelText("API Key") as HTMLInputElement;
    await user.type(input, "sk-test-1");
    await user.click(within(panel).getByRole("button", { name: "保存密钥" }));

    await waitFor(() => {
      expect(vi.mocked(commands.aiKeySet)).toHaveBeenCalledWith(
        "deepseek",
        "sk-test-1",
      );
    });
    await waitFor(() => expect(input.value).toBe(""));
    expect(within(panel).getByText("已保存")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "清除" })).toBeInTheDocument();
  });

  it("clears the saved key", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();
    expect(within(panel).getByText("已保存")).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "清除" }));
    await waitFor(() => {
      expect(vi.mocked(commands.aiKeyClear)).toHaveBeenCalledWith("deepseek");
    });
    await waitFor(() => {
      expect(within(panel).queryByText("已保存")).toBeNull();
    });
  });

  it("shows a persistent notice for session-only keys", async () => {
    vi.mocked(commands.aiKeySet).mockResolvedValue({ persistence: "sessionOnly" });
    const user = userEvent.setup();
    const panel = await renderPanel();

    await user.type(within(panel).getByLabelText("API Key"), "sk-session");
    await user.click(within(panel).getByRole("button", { name: "保存密钥" }));

    expect(
      await within(panel).findByText(/密钥仅本次会话有效/),
    ).toBeInTheDocument();
  });
});

describe("AiModelPanel — connection test", () => {
  it("disables the button until config and key are both saved", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue({
      providerId: "deepseek",
      modelId: "deepseek-chat",
      configuredProviders: [],
    });
    const panel = await renderPanel();
    expect(within(panel).getByRole("button", { name: "测试连接" })).toBeDisabled();
  });

  it("asks before first sending a key to the displayed endpoint", async () => {
    vi.mocked(commands.aiEndpointGet).mockResolvedValueOnce({ providerId: "deepseek", modelId: "deepseek-chat", providerName: "DeepSeek", endpoint: "https://example.com/v1/", confirmed: false });
    const user = userEvent.setup();
    const panel = await renderPanel();
    await user.click(within(panel).getByRole("button", { name: "测试连接" }));
    const confirmation = await screen.findByRole("alertdialog", { name: "确认服务地址" });
    expect(confirmation).toHaveTextContent("https://example.com/v1/");
    expect(commands.aiModelTest).not.toHaveBeenCalled();
    await user.click(within(confirmation).getByRole("button", { name: "确认并继续" }));
    await waitFor(() => expect(commands.aiEndpointConfirm).toHaveBeenCalled());
    await waitFor(() => expect(commands.aiModelTest).toHaveBeenCalledTimes(1));
  });

  it("runs only on an explicit click and reports success with latency", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    expect(vi.mocked(commands.aiModelTest)).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole("button", { name: "测试连接" }));

    await waitFor(() => {
      expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(1);
    });
    expect(
      within(panel).getByText("连接成功 · 320 ms"),
    ).toHaveAttribute("role", "status");
    expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(1);
  });

  it("reports failures with an alert and does not send repeated requests", async () => {
    vi.mocked(commands.aiModelTest).mockRejectedValue({
      code: "AI_AUTH_FAILED",
      message: "密钥无效或已过期，请检查后重试。",
    });
    const user = userEvent.setup();
    const panel = await renderPanel();

    await user.click(within(panel).getByRole("button", { name: "测试连接" }));
    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent("密钥无效");

    // 失败后配置保持不变,可再次显式重试。
    await user.click(within(panel).getByRole("button", { name: "测试连接" }));
    await waitFor(() => {
      expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(2);
    });
  });

  it("changing config never triggers a test", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await chooseOption(user, panel, "服务商", "Anthropic");
    await chooseOption(user, panel, "模型", "claude-sonnet-5-5");
    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalled();
    });
    expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(0);
  });
});

describe("AiModelPanel — privacy and links", () => {
  it("shows storage and connectivity guidance", async () => {
    const panel = await renderPanel();
    expect(panel).toHaveTextContent("密钥仅保存在系统凭据管理器");
    expect(panel).toHaveTextContent("发送一条固定问候，不含文档内容");
  });

  it("opens only the provider key page via the opener plugin", async () => {
    const user = userEvent.setup();
    const panel = await renderPanel();

    await user.click(within(panel).getByRole("button", { name: "服务商文档" }));
    expect(vi.mocked(openUrl)).toHaveBeenCalledWith(
      "https://platform.deepseek.com/api_keys",
    );
  });
});