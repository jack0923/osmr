import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Tabs, type TabItem } from "../src/components/Tabs";

type Id = "first" | "second" | "third";

const TABS: TabItem<Id>[] = [
  {
    id: "first",
    label: "第一组",
    content: <button type="button">第一组操作</button>,
  },
  {
    id: "second",
    label: "第二组",
    content: <button type="button">第二组操作</button>,
  },
  {
    id: "third",
    label: "第三组",
    content: <button type="button">第三组操作</button>,
  },
];

function Harness({
  orientation,
}: {
  orientation?: "vertical" | "horizontal";
}) {
  const [activeId, setActiveId] = useState<Id>("first");
  return (
    <Tabs
      ariaLabel="测试分类"
      idPrefix="test"
      orientation={orientation}
      tabs={TABS}
      activeId={activeId}
      onChange={setActiveId}
    />
  );
}

describe("tabs component", () => {
  it("exposes tablist semantics and associates the selected tab with the panel", () => {
    render(<Harness />);

    const tablist = screen.getByRole("tablist", { name: "测试分类" });
    expect(tablist).toHaveAttribute("aria-orientation", "vertical");
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "第一组",
      "第二组",
      "第三组",
    ]);

    const first = within(tablist).getByRole("tab", { name: "第一组" });
    expect(first).toHaveAttribute("aria-selected", "true");
    expect(first).toHaveAttribute("aria-controls", "test-panel-first");
    expect(within(tablist).getByRole("tab", { name: "第二组" })).not.toHaveAttribute(
      "aria-controls",
    );

    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("id", "test-panel-first");
    expect(panel).toHaveAttribute("aria-labelledby", "test-tab-first");
  });

  it("keeps only the active tab in the Tab sequence and mounts only its panel", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const active = screen.getByRole("tab", { name: "第一组" });
    expect(active).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: "第二组" })).toHaveAttribute(
      "tabindex",
      "-1",
    );

    active.focus();
    await user.tab();

    expect(screen.getByRole("button", { name: "第一组操作" })).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("第一组操作");
    expect(screen.queryByText("第二组操作")).not.toBeInTheDocument();
  });

  it("moves selection with arrow keys, wraps and supports Home/End", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    screen.getByRole("tab", { name: "第一组" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: "第二组" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "第二组" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("第二组操作");

    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(screen.getByRole("tab", { name: "第三组" })).toHaveFocus();

    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "第一组" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "第三组" })).toHaveFocus();
  });

  it("uses left/right arrows for horizontal orientation and ignores vertical keys", async () => {
    const user = userEvent.setup();
    render(<Harness orientation="horizontal" />);

    const tablist = screen.getByRole("tablist", { name: "测试分类" });
    expect(tablist).toHaveAttribute("aria-orientation", "horizontal");

    screen.getByRole("tab", { name: "第一组" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "第二组" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: "第二组" })).toHaveFocus();
  });

  it("selects on click and announces badge state through the tab name", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Tabs
        ariaLabel="测试分类"
        idPrefix="badge"
        activeId="first"
        onChange={onChange}
        tabs={[
          { id: "first", label: "第一组", content: <p>一</p> },
          {
            id: "second",
            label: "第二组",
            content: <p>二</p>,
            badge: true,
            badgeLabel: "有新版本就绪",
          },
        ]}
      />,
    );

    const second = screen.getByRole("tab", { name: "第二组，有新版本就绪" });
    const dot = second.querySelector('[data-slot="tabs-badge"]');
    expect(dot).not.toBeNull();
    expect(dot).toHaveAttribute("aria-hidden", "true");

    await user.click(second);
    expect(onChange).toHaveBeenCalledWith("second");
  });
});