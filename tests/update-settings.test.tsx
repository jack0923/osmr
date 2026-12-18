import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateSnapshot } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  listSystemFonts: vi.fn(),
}));

import * as commands from "../src/api/commands";
import {
  SettingsDialog,
  type UpdatePanelState,
} from "../src/components/SettingsDialog";
import { AppearanceProvider } from "../src/features/settings/useAppearance";

const SNAPSHOT: UpdateSnapshot = {
  enabled: true,
  channel: "stable",
  currentVersion: "0.1.0",
  devBuild: false,
  phase: "idle",
  version: null,
  notes: null,
  error: null,
};

function panel(overrides: Partial<UpdatePanelState> = {}): UpdatePanelState {
  return {
    snapshot: SNAPSHOT,
    outcome: null,
    error: null,
    onCheck: vi.fn(),
    onInstall: vi.fn(),
    ...overrides,
  };
}

function renderPanel(update: UpdatePanelState) {
  return render(
    <AppearanceProvider>
      <SettingsDialog open onClose={() => {}} update={update} />
    </AppearanceProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(commands.listSystemFonts).mockResolvedValue([
    {
      family: "Consolas",
      displayName: "Consolas",
      supportsCjk: false,
      supportsLatin: true,
      monospaced: true,
    },
  ]);
});

async function findUpdateRegion() {
  const user = userEvent.setup();
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("tab", { name: /^更新/ }));
  return within(dialog).getByRole("region", { name: "更新" });
}

describe("settings panel — about/update section", () => {
  it("shows the current version, channel and check action", async () => {
    const user = userEvent.setup();
    const update = panel();
    renderPanel(update);
    const region = await findUpdateRegion();

    expect(within(region).getByText("当前版本 0.1.0 · 稳定版")).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "检查更新" }));
    expect(update.onCheck).toHaveBeenCalledTimes(1);
  });

  it("marks dev builds as development versions", async () => {
    renderPanel(
      panel({
        snapshot: { ...SNAPSHOT, channel: "dev", devBuild: true },
      }),
    );
    const region = await findUpdateRegion();
    expect(within(region).getByText("当前版本 0.1.0 · 开发版")).toBeInTheDocument();
  });

  it("shows progress while checking and disables the action", async () => {
    const update = panel({
      snapshot: { ...SNAPSHOT, phase: "checking" },
    });
    renderPanel(update);
    const region = await findUpdateRegion();

    expect(within(region).getByText("正在检查更新…")).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "检查更新" })).toBeDisabled();
  });

  it("reports the up-to-date result", async () => {
    renderPanel(panel({ outcome: "upToDate" }));
    const region = await findUpdateRegion();
    expect(within(region).getByText("已是最新版本")).toBeInTheDocument();
  });

  it("shows a ready update with notes and the restart action", async () => {
    const user = userEvent.setup();
    const update = panel({
      outcome: "ready",
      snapshot: {
        ...SNAPSHOT,
        phase: "ready",
        version: "0.2.0",
        notes: "改进阅读体验。",
      },
    });
    renderPanel(update);
    const region = await findUpdateRegion();

    expect(within(region).getByText("新版本 0.2.0 已就绪")).toBeInTheDocument();
    expect(within(region).getByText("改进阅读体验。")).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "重启更新" }));
    expect(update.onInstall).toHaveBeenCalledTimes(1);
  });

  it("shows a concise failure with retry", async () => {
    const user = userEvent.setup();
    const update = panel({ error: "无法连接更新服务，请稍后重试。" });
    renderPanel(update);
    const region = await findUpdateRegion();

    expect(
      within(region).getByText("无法连接更新服务，请稍后重试。"),
    ).toBeInTheDocument();
    await user.click(within(region).getByRole("button", { name: "重试" }));
    expect(update.onCheck).toHaveBeenCalledTimes(1);
  });

  it("hides the check entry for builds that do not update", async () => {
    renderPanel(
      panel({
        snapshot: {
          ...SNAPSHOT,
          enabled: false,
          channel: null,
        },
      }),
    );
    const region = await findUpdateRegion();

    expect(within(region).getByText("当前版本 0.1.0")).toBeInTheDocument();
    expect(within(region).getByText("此构建不参与更新。")).toBeInTheDocument();
    expect(
      within(region).queryByRole("button", { name: "检查更新" }),
    ).not.toBeInTheDocument();
  });

  it("marks the update group when a new version is ready without switching groups", async () => {
    renderPanel(
      panel({
        outcome: "ready",
        snapshot: {
          ...SNAPSHOT,
          phase: "ready",
          version: "0.2.0",
          notes: null,
        },
      }),
    );
    const dialog = await screen.findByRole("dialog");

    const updatesTab = within(dialog).getByRole("tab", {
      name: "更新，有新版本就绪",
    });
    expect(updatesTab.querySelector('[data-slot="tabs-badge"]')).not.toBeNull();
    expect(within(dialog).getByRole("tab", { name: "外观" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("does not mark the update group when no update is ready", async () => {
    renderPanel(panel());
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByRole("tab", { name: "更新" })).toBeInTheDocument();
    expect(dialog.querySelector('[data-slot="tabs-badge"]')).toBeNull();
  });
});
