import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemFontFamily } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  listSystemFonts: vi.fn(),
}));

import * as commands from "../src/api/commands";
import { SettingsDialog } from "../src/components/SettingsDialog";
import { STORAGE_KEY } from "../src/features/settings/appearance";
import { AppearanceProvider } from "../src/features/settings/useAppearance";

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

function renderSettings() {
  return render(
    <AppearanceProvider>
      <Harness />
    </AppearanceProvider>,
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function showTab(user: User, group: string) {
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("tab", { name: group }));
  return dialog;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(commands.listSystemFonts).mockResolvedValue(SYSTEMS);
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
    renderSettings();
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

    const details = dialog.querySelector("details");
    expect(details).not.toBeNull();
    await user.click(within(dialog).getByText("查看字体许可全文"));
    expect(details?.open).toBe(true);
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
    expect(tabs).toEqual(["外观", "翻译", "关于"]);
  });

  it("orders all four groups when update state is available", async () => {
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
    expect(tabs).toEqual(["外观", "翻译", "更新", "关于"]);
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
    const body = dialog.querySelector<HTMLElement>(".modal-body");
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
      within(dialog).getByRole("button", { name: "中文字体" }),
    ).toHaveFocus();
  });
});
