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
  it("previews with the selected stacks and updates immediately", async () => {
    const user = userEvent.setup();
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    const chineseSample = within(dialog).getByText(
      "春风又绿江南岸，明月何时照我还。",
    );
    expect(chineseSample.style.fontFamily).toContain(
      "OSMR HarmonyOS Sans SC",
    );
    const code = within(dialog).getByText(
      'const greeting = "你好，OpenSpecMarkdownReader";',
    );
    expect(code.style.fontFamily).toContain("OSMR JetBrains Mono");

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
        within(dialog).getByText(
          "春风又绿江南岸，明月何时照我还。",
        ).style.fontFamily,
      ).toContain('"Microsoft YaHei"');
    });
  });

  it("displays the required HarmonyOS Sans notice and license texts", async () => {
    renderSettings();
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).getByText(
        "本应用使用 HarmonyOS Sans 字体（© Huawei Device Co., Ltd.）。",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/JetBrains Mono ©/),
    ).toBeInTheDocument();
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
