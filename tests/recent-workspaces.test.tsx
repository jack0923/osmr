import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RecentWorkspaces } from "../src/components/RecentWorkspaces";
import type { WorkspaceRegistryEntry } from "../src/types/ipc";

function entry(overrides: Partial<WorkspaceRegistryEntry> = {}): WorkspaceRegistryEntry {
  return {
    key: "k1",
    displayPath: "D:\\ws",
    lastOpenedAt: 1_700_000_000_000,
    available: true,
    ...overrides,
  };
}

describe("RecentWorkspaces", () => {
  it("渲染条目并按点击调用 onOpen", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(
      <RecentWorkspaces
        entries={[entry({ key: "k1", displayPath: "D:\\ws" })]}
        onOpen={onOpen}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByText("D:\\ws")).toBeInTheDocument();
    await user.click(screen.getByText("D:\\ws"));
    expect(onOpen).toHaveBeenCalledWith("D:\\ws");
  });

  it("路径已不在的条目标记且不可打开", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(
      <RecentWorkspaces
        entries={[entry({ key: "k1", available: false })]}
        onOpen={onOpen}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByText("路径已不在")).toBeInTheDocument();
    await user.click(screen.getByText("D:\\ws"));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("点击移除调用 onRemove 并带出条目 key", async () => {
    const onRemove = vi.fn();
    const user = userEvent.setup();
    render(
      <RecentWorkspaces
        entries={[entry({ key: "k1" })]}
        onOpen={vi.fn()}
        onRemove={onRemove}
      />,
    );

    await user.click(screen.getByRole("button", { name: "移除最近记录：D:\\ws" }));
    expect(onRemove).toHaveBeenCalledWith("k1");
  });

  it("空列表不渲染任何内容", () => {
    const { container } = render(
      <RecentWorkspaces entries={[]} onOpen={vi.fn()} onRemove={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});