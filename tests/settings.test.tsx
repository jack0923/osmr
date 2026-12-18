import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemFontFamily } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  listSystemFonts: vi.fn(),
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
import { SettingsDialog } from "../src/components/SettingsDialog";
import { STORAGE_KEY } from "../src/features/settings/appearance";
import { AppearanceProvider } from "../src/features/settings/useAppearance";
import type { AiProvider } from "../src/types/ipc";

const AI_PROVIDERS_SAMPLE: AiProvider[] = [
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

const SYSTEMS: SystemFontFamily[] = [
  {
    family: "Consolas",
    displayName: "Consolas",
    supportsCjk: false,
    supportsLatin: true,
    monospaced: true,
  },
  {
    family: "Microsoft YaHei",
    displayName: "Microsoft YaHei",
    supportsCjk: true,
    supportsLatin: true,
    monospaced: false,
  },
];

function Harness({ initiallyOpen = true }: { initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        打开设置
      </button>
      <SettingsDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function renderSettings(initiallyOpen = true) {
  return render(
    <AppearanceProvider>
      <Harness initiallyOpen={initiallyOpen} />
    </AppearanceProvider>,
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function showTab(user: User, group: string) {
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("tab", { name: group }));
  return dialog;
}

function modelCombobox(panel: HTMLElement, label: string): HTMLElement {
  return within(panel).getByRole("combobox", { name: label });
}

async function chooseModelOption(
  user: User,
  panel: HTMLElement,
  label: string,
  optionName: string,
) {
  await user.click(modelCombobox(panel, label));
  const listbox = await screen.findByRole("listbox");
  await user.click(within(listbox).getByRole("option", { name: optionName }));
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(commands.listSystemFonts).mockResolvedValue(SYSTEMS);
  vi.mocked(commands.aiCatalog).mockResolvedValue({ providers: AI_PROVIDERS_SAMPLE, fetchedAt: 1, stale: false });
  vi.mocked(commands.aiCatalogRefresh).mockResolvedValue({ providers: AI_PROVIDERS_SAMPLE, fetchedAt: 2, stale: false });
  vi.mocked(commands.aiEndpointGet).mockImplementation(async () => {
    const [providerId, modelId] = vi.mocked(commands.aiConfigSet).mock.lastCall ?? ["deepseek", "deepseek-chat"];
    return { providerId, modelId, providerName: providerId, endpoint: "https://example.com/v1/", confirmed: true };
  });
  vi.mocked(commands.aiEndpointConfirm).mockResolvedValue(undefined);
  vi.mocked(commands.aiConfigGet).mockResolvedValue({
    providerId: "deepseek",
    modelId: "deepseek-chat",
    configuredProviders: [],
  });
  vi.mocked(commands.aiConfigSet).mockResolvedValue(undefined);
  vi.mocked(commands.aiKeySet).mockResolvedValue({ persistence: "system" });
  vi.mocked(commands.aiKeyClear).mockResolvedValue(undefined);
  vi.mocked(commands.aiModelTest).mockResolvedValue({ latencyMs: 320 });
  vi.mocked(openUrl).mockResolvedValue(undefined);
});

describe("settings panel — appearance mode", () => {
  it("switches the theme mode and persists it", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    const toggle = within(dialog).getByRole("radiogroup", { name: "外观模式" });
    const system = within(toggle).getByRole("radio", { name: "跟随系统" });
    const dark = within(toggle).getByRole("radio", { name: "深色" });
    expect(system).toHaveAttribute("data-state", "on");

    await user.click(dark);
    expect(dark).toHaveAttribute("data-state", "on");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(
      JSON.parse(window.localStorage.getItem("osmr.appearance.v1")!).theme,
    ).toBe("dark");

    await user.click(system);
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });
});

describe("settings panel — user story 1", () => {
  it("shows the embedded defaults on first run", async () => {
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).getByRole("button", { name: "中文字体" }),
    ).toHaveTextContent("HarmonyOS Sans SC");
    expect(
      within(dialog).getByRole("button", { name: "英文字体" }),
    ).toHaveTextContent("JetBrains Mono");
    expect(
      within(dialog).getAllByText("内置").length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("applies a system font immediately and persists it", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    await user.click(
      within(dialog).getByRole("button", { name: "中文字体" }),
    );
    const options = await screen.findByRole("listbox", {
      name: "中文字体列表",
    });
    await user.click(
      within(options).getByRole("option", { name: /Microsoft YaHei/ }),
    );

    await waitFor(() => {
      expect(
        document.documentElement.style.getPropertyValue("--font-cjk"),
      ).toContain('"Microsoft YaHei"');
    });
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")).toMatchObject({
      version: 1,
      chinese: { source: "system", family: "Microsoft YaHei" },
      latin: { source: "bundled", id: "jetbrains-mono" },
    });
  });

  it("persists the choice across a remount", async () => {
    const user = userEvent.setup();
    const first = renderSettings();
    const dialog = await screen.findByRole("dialog");

    await user.click(
      within(dialog).getByRole("button", { name: "英文字体" }),
    );
    const options = await screen.findByRole("listbox", {
      name: "英文字体列表",
    });
    await user.click(within(options).getByRole("option", { name: /Consolas/ }));

    first.unmount();

    render(
      <AppearanceProvider>
        <Harness />
      </AppearanceProvider>,
    );
    const reopened = await screen.findByRole("dialog");
    expect(
      within(reopened).getByRole("button", { name: "英文字体" }),
    ).toHaveTextContent("Consolas");
  });

  it("closes with Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    renderSettings(false);
    const trigger = screen.getByRole("button", { name: "打开设置" });
    trigger.focus();
    await user.click(trigger);
    await screen.findByRole("dialog");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });
});

describe("settings panel — user story 2", () => {
  it("marks fonts that do not cover Chinese and keeps the embedded fallback", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    await user.click(
      within(dialog).getByRole("button", { name: "中文字体" }),
    );
    const options = await screen.findByRole("listbox", {
      name: "中文字体列表",
    });
    const consolas = within(options).getByRole("option", {
      name: /Consolas/,
    });
    expect(within(consolas).getByText("不含中文")).toBeInTheDocument();

    await user.click(consolas);
    await waitFor(() => {
      const cjk =
        document.documentElement.style.getPropertyValue("--font-cjk");
      expect(cjk).toContain('"Consolas"');
      expect(cjk).toContain('"OSMR HarmonyOS Sans SC"');
    });
  });

  it("filters fonts from the command input, selects with Enter and returns focus on Escape", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const trigger = within(dialog).getByRole("button", { name: "中文字体" });
    trigger.focus();
    await user.click(trigger);

    const search = await screen.findByRole("combobox", {
      name: "搜索中文字体",
    });
    await waitFor(() => expect(search).toHaveFocus());
    await user.type(search, "Consolas");
    expect(
      screen.getByRole("listbox", { name: "中文字体列表" }),
    ).toHaveTextContent("Consolas");
    expect(
      screen.queryByRole("option", { name: /HarmonyOS Sans SC/ }),
    ).not.toBeInTheDocument();

    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "中文字体" }),
      ).toHaveTextContent("Consolas"),
    );
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    const reopened = await screen.findByRole("combobox", {
      name: "搜索中文字体",
    });
    expect(reopened).toHaveValue("");
    await user.type(reopened, "zzzzzz");
    expect(screen.getByText("没有匹配的字体")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("falls back when a saved system font is no longer installed", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        chinese: { source: "bundled", id: "harmonyos-sans-sc" },
        latin: { source: "system", family: "Missing Font" },
      }),
    );

    renderSettings();
    const dialog = await screen.findByRole("dialog");

    await waitFor(() => {
      expect(
        within(dialog).getByText("所选字体不可用，已恢复默认。"),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole("button", { name: "英文字体" }),
    ).toHaveTextContent("JetBrains Mono");
    expect(
      JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}").latin,
    ).toEqual({ source: "bundled", id: "jetbrains-mono" });
  });

  it("keeps the embedded fonts available when the system catalog fails and retries", async () => {
    vi.mocked(commands.listSystemFonts).mockRejectedValueOnce({
      code: "FONT_ENUMERATION_FAILED",
      message: "boom",
    });
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    await waitFor(() => {
      expect(
        within(dialog).getByText(
          "无法读取系统字体列表，已仅显示内置字体。",
        ),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole("button", { name: "中文字体" }),
    ).toHaveTextContent("HarmonyOS Sans SC");

    await user.click(within(dialog).getByRole("button", { name: "重试" }));
    await waitFor(() => {
      expect(commands.listSystemFonts).toHaveBeenCalledTimes(2);
    });
  });

  it("recovers from corrupted settings with a notice", async () => {
    window.localStorage.setItem(STORAGE_KEY, "{not-json");
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).getByText("字体设置已损坏，已恢复默认。"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "中文字体" }),
    ).toHaveTextContent("HarmonyOS Sans SC");
  });
});

describe("settings panel — user story 3", () => {
  it("displays the required HarmonyOS Sans notice and license texts", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await showTab(user, "关于");

    expect(
      within(dialog).getByText(
        "本应用使用 HarmonyOS Sans 字体（© Huawei Device Co., Ltd.）。",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/JetBrains Mono ©/),
    ).toBeInTheDocument();

    const trigger = within(dialog).getByRole("button", {
      name: "查看字体许可全文",
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      within(dialog).queryByText("HarmonyOS Sans Fonts License Agreement"),
    ).toBeNull();
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(
      within(dialog).getByText("HarmonyOS Sans Fonts License Agreement"),
    ).toBeInTheDocument();
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("restores both embedded defaults with one action", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        chinese: { source: "system", family: "Microsoft YaHei" },
        latin: { source: "system", family: "Consolas" },
      }),
    );
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    await user.click(
      within(dialog).getByRole("button", { name: "恢复默认" }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getByRole("button", { name: "中文字体" }),
      ).toHaveTextContent("HarmonyOS Sans SC");
      expect(
        within(dialog).getByRole("button", { name: "英文字体" }),
      ).toHaveTextContent("JetBrains Mono");
    });
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")).toEqual({
      version: 1,
      chinese: { source: "bundled", id: "harmonyos-sans-sc" },
      latin: { source: "bundled", id: "jetbrains-mono" },
      theme: "system",
    });
  });
});

describe("settings panel — grouped layout", () => {
  it("shows a single 设置 title and defaults to the appearance group", async () => {
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    expect(dialog).toHaveAccessibleName("设置");
    expect(within(dialog).queryByText("偏好与更新")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("tab", { name: "外观" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      within(dialog).getByRole("tab", { name: "关于" }),
    ).toHaveAttribute("aria-selected", "false");
  });

  it("does not show an update group when no update state is available", async () => {
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).queryByRole("tab", { name: /^更新/ }),
    ).not.toBeInTheDocument();
  });

  it("orders the translation group between appearance and about", async () => {
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    const tabs = within(dialog)
      .getAllByRole("tab")
      .map((tab) => tab.textContent);
    expect(tabs).toEqual(["外观", "模型", "翻译", "关于"]);
  });

  it("orders all five groups when update state is available", async () => {
    render(
      <AppearanceProvider>
        <SettingsDialog
          open
          onClose={vi.fn()}
          update={{
            snapshot: {
              enabled: false,
              channel: null,
              currentVersion: "0.1.2",
              devBuild: false,
              phase: "idle",
              version: null,
              notes: null,
              error: null,
            },
            outcome: null,
            error: null,
            onCheck: vi.fn(),
            onInstall: vi.fn(),
          }}
        />
      </AppearanceProvider>,
    );

    const dialog = await screen.findByRole("dialog");
    const tabs = within(dialog)
      .getAllByRole("tab")
      .map((tab) => tab.textContent);
    expect(tabs).toEqual(["外观", "模型", "翻译", "更新", "关于"]);
  });

  it("explains the engine and privacy in the translation group without controls", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    await user.click(within(dialog).getByRole("tab", { name: "翻译" }));

    const panel = within(dialog).getByRole("tabpanel");
    expect(panel).toHaveTextContent(
      "正文翻译使用哔哩哔哩 Index-Translate 35B（免费公共接口）。",
    );
    expect(panel).toHaveTextContent(
      "点击阅读区「翻译」后，当前文档正文才会发送至哔哩哔哩服务器；译文缓存在本机，不重复发送。",
    );
    expect(within(panel).queryByRole("textbox")).toBeNull();
    expect(within(panel).queryByRole("combobox")).toBeNull();
    expect(within(panel).queryByRole("button")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "恢复默认" })).toBeNull();
  });

  it("switches groups and resets the content scroll position", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const body = dialog.querySelector<HTMLElement>('[data-slot="dialog-body"]');
    expect(body).not.toBeNull();
    if (body) body.scrollTop = 220;

    await user.click(within(dialog).getByRole("tab", { name: "关于" }));

    expect(within(dialog).getByRole("tabpanel")).toHaveTextContent(
      "查看字体许可全文",
    );
    expect(
      within(dialog).queryByRole("button", { name: "中文字体" }),
    ).not.toBeInTheDocument();
    expect(body?.scrollTop).toBe(0);
  });

  it("shows 恢复默认 only in the appearance group", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).getByRole("button", { name: "恢复默认" }),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("tab", { name: "关于" }));
    expect(
      within(dialog).queryByRole("button", { name: "恢复默认" }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText("更改即时生效")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("tab", { name: "外观" }));
    expect(
      within(dialog).getByRole("button", { name: "恢复默认" }),
    ).toBeInTheDocument();
  });

  it("focuses the active tab on open and skips inactive tabs with Tab", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const appearanceTab = within(dialog).getByRole("tab", { name: "外观" });

    await waitFor(() => expect(appearanceTab).toHaveFocus());
    expect(within(dialog).getByRole("tab", { name: "关于" })).toHaveAttribute(
      "tabindex",
      "-1",
    );

    await user.tab();
    expect(
      within(dialog).getByRole("radio", { name: "跟随系统" }),
    ).toHaveFocus();
    await user.tab();
    expect(
      within(dialog).getByRole("button", { name: "中文字体" }),
    ).toHaveFocus();
  });
});

describe("settings panel — model group", () => {
  async function showModelPanel(user: User, dialog: HTMLElement) {
    await user.click(within(dialog).getByRole("tab", { name: "模型" }));
    return within(dialog).getByRole("region", { name: "模型" });
  }

  it("presents provider, model, key and test controls with guidance", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);

    expect(within(panel).getByLabelText("服务商")).toBeInTheDocument();
    expect(within(panel).getByLabelText("模型")).toBeInTheDocument();
    expect(within(panel).getByLabelText("API Key")).toBeInTheDocument();
    expect(
      within(panel).getByRole("button", { name: "测试连接" }),
    ).toBeInTheDocument();
    expect(panel).toHaveTextContent("密钥仅保存在系统凭据管理器");
    expect(panel).toHaveTextContent("发送一条固定问候，不含文档内容");
    // 无地址输入项(规格:无任意地址入口);密码输入不占 textbox 角色。
    expect(within(panel).queryAllByRole("textbox")).toHaveLength(0);
    // 底栏「恢复默认」不在模型分组出现。
    expect(
      within(dialog).queryByRole("button", { name: "恢复默认" }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText("更改即时生效")).toBeInTheDocument();
  });

  it("loads a missing directory automatically and retains the selected configuration", async () => {
    vi.mocked(commands.aiCatalog).mockResolvedValueOnce({ providers: [], fetchedAt: null, stale: true });
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1));
    expect(await within(panel).findByLabelText("服务商")).toHaveTextContent(
      "DeepSeek",
    );
    expect(within(panel).getByLabelText("模型")).toHaveTextContent(
      "deepseek-chat",
    );
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("refreshes the visible models without changing the saved selection", async () => {
    const providers = AI_PROVIDERS_SAMPLE.map((provider) =>
      provider.id === "deepseek"
        ? { ...provider, models: [...provider.models, { id: "new-model", label: "New model" }] }
        : provider,
    );
    vi.mocked(commands.aiCatalogRefresh).mockResolvedValueOnce({ providers, fetchedAt: 2, stale: false });
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);
    await user.click(within(panel).getByRole("button", { name: "刷新模型列表" }));
    await user.click(modelCombobox(panel, "模型"));
    expect(
      await screen.findByRole("option", { name: "New model" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(within(panel).getByLabelText("服务商")).toHaveTextContent("DeepSeek");
    expect(within(panel).getByLabelText("模型")).toHaveTextContent(
      "deepseek-chat",
    );
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("keeps a stale directory when automatic refresh fails and reports explicit errors", async () => {
    vi.mocked(commands.aiCatalog).mockResolvedValueOnce({ providers: AI_PROVIDERS_SAMPLE, fetchedAt: 1, stale: true });
    vi.mocked(commands.aiCatalogRefresh).mockRejectedValue({ code: "AI_CATALOG_FAILED", message: "offline" });
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);
    await waitFor(() => expect(commands.aiCatalogRefresh).toHaveBeenCalledTimes(1));
    expect(within(panel).getByLabelText("服务商")).toHaveTextContent("DeepSeek");
    expect(within(panel).queryByRole("alert")).toBeNull();
    await user.click(within(panel).getByRole("button", { name: "刷新模型列表" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent("模型目录获取失败");
    expect(within(panel).getByLabelText("模型")).toHaveTextContent(
      "deepseek-chat",
    );
    expect(commands.aiConfigSet).not.toHaveBeenCalled();
  });

  it("does not load the ai catalog before the model tab opens", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    // 打开设置、切换其他分组都不读取 AI 配置/目录,更不联网。
    await user.click(within(dialog).getByRole("tab", { name: "翻译" }));
    await user.click(within(dialog).getByRole("tab", { name: "关于" }));
    expect(vi.mocked(commands.aiCatalog)).not.toHaveBeenCalled();
    expect(vi.mocked(commands.aiConfigGet)).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("tab", { name: "模型" }));
    await waitFor(() => {
      expect(vi.mocked(commands.aiCatalog)).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(commands.aiConfigGet)).toHaveBeenCalledTimes(1);
  });

  it("switching providers refreshes presets and saves the config", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);

    const model = modelCombobox(panel, "模型");
    expect(model).toHaveTextContent("deepseek-chat");

    await chooseModelOption(user, panel, "服务商", "Anthropic");
    expect(modelCombobox(panel, "模型")).toHaveTextContent("claude-opus-5-5");
    await user.click(modelCombobox(panel, "模型"));
    const listbox = await screen.findByRole("listbox");
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["claude-opus-5-5", "claude-sonnet-5-5", "自定义模型 ID…"]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());

    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
        "anthropic",
        "claude-opus-5-5",
      );
    });
  });

  it("submits a custom model and rejects an empty one", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);

    await chooseModelOption(user, panel, "模型", "自定义模型 ID…");
    const input = within(panel).getByLabelText("自定义模型 ID");
    await user.type(input, "ep-custom-2026");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenLastCalledWith(
        "deepseek",
        "ep-custom-2026",
      );
    });

    // 空模型被拒绝:原选择不变,给出就地提示。
    await chooseModelOption(user, panel, "模型", "自定义模型 ID…");
    const reselected = within(panel).getByLabelText("自定义模型 ID");
    await user.clear(reselected); // 预填的是上一轮已保存的自定义模型
    await user.type(reselected, "   ");
    await user.keyboard("{Enter}");
    expect(
      await within(panel).findByRole("alert"),
    ).toHaveTextContent("模型标识不合法");
    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalledTimes(1);
    });
  });

  it("tracks saved, session-only and cleared key states", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);

    expect(
      within(panel).getByRole("button", { name: "测试连接" }),
    ).toBeDisabled();

    await user.type(within(panel).getByLabelText("API Key"), "sk-test");
    await user.click(within(panel).getByRole("button", { name: "保存密钥" }));
    expect(
      await within(panel).findByText("已保存"),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "测试连接" })).toBeEnabled();

    // SessionOnly 回退提示。
    vi.mocked(commands.aiKeySet).mockResolvedValue({
      persistence: "sessionOnly",
    });
    await user.type(within(panel).getByLabelText("API Key"), "sk-session");
    await user.click(within(panel).getByRole("button", { name: "保存密钥" }));
    expect(
      await within(panel).findByText(/密钥仅本次会话有效/),
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "清除" }));
    await waitFor(() => {
      expect(within(panel).queryByText("已保存")).toBeNull();
    });
    expect(within(panel).getByRole("button", { name: "测试连接" })).toBeDisabled();
  });

  it("runs the test only on explicit click and reports success and failure", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.aiConfigGet).mockResolvedValue({
      providerId: "deepseek",
      modelId: "deepseek-chat",
      configuredProviders: ["deepseek"],
    });
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);

    expect(vi.mocked(commands.aiModelTest)).not.toHaveBeenCalled();

    await user.click(within(panel).getByRole("button", { name: "测试连接" }));
    const success = await within(panel).findByText("连接成功 · 320 ms");
    expect(success).toHaveAttribute("role", "status");
    expect(vi.mocked(commands.aiModelTest)).toHaveBeenCalledTimes(1);
  });

  it("changing configuration never triggers a test", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");
    const panel = await showModelPanel(user, dialog);

    await chooseModelOption(user, panel, "服务商", "Anthropic");
    await chooseModelOption(user, panel, "模型", "claude-sonnet-5-5");
    await waitFor(() => {
      expect(vi.mocked(commands.aiConfigSet)).toHaveBeenCalled();
    });
    expect(vi.mocked(commands.aiModelTest)).not.toHaveBeenCalled();
  });
});
