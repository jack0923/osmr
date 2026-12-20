import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../src/components/ui";
import { FindBar } from "../src/components/FindBar";

function TooltipHarness() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" aria-label="保存文档">
            保存
          </Button>
        </TooltipTrigger>
        <TooltipContent>保存（Ctrl+S）</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

describe("Tooltip", () => {
  it("reveals on hover and focus, closes with Escape and keeps the accessible name", async () => {
    const user = userEvent.setup();
    render(<TooltipHarness />);
    const button = screen.getByRole("button", { name: "保存文档" });
    expect(button).not.toHaveAttribute("title");

    await user.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("保存（Ctrl+S）");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());

    button.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("保存（Ctrl+S）");
    expect(button).toHaveFocus();
  });

  it("works without an explicit provider and composes with a nested asChild trigger", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip>
        <TooltipTrigger asChild>
          <Button asChild variant="link">
            <a href="#target" aria-label="文档链接">
              跳转
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>打开文档</TooltipContent>
      </Tooltip>,
    );

    const link = screen.getByRole("link", { name: "文档链接" });
    link.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("打开文档");
    expect(link).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it("renders a token-colored arrow aligned to the tooltip edge", async () => {
    const user = userEvent.setup();
    render(<TooltipHarness />);

    await user.hover(screen.getByRole("button", { name: "保存文档" }));
    const tooltip = await screen.findByRole("tooltip");
    const arrow = tooltip.querySelector('[data-slot="tooltip-arrow"]');
    expect(arrow).not.toBeNull();
    expect(arrow).toHaveAttribute("viewBox", "0 0 12 6");
    expect(arrow).not.toHaveClass("rotate-45");
    expect(arrow?.querySelector(".fill-surface-raised")).not.toBeNull();
    expect(arrow?.querySelector(".stroke-line-strong")).not.toBeNull();
  });

  it("is used by FindBar icon buttons instead of native title", async () => {
    const user = userEvent.setup();
    render(
      <FindBar
        query="x"
        matchCount={2}
        highlightedCount={2}
        activeIndex={0}
        scopeLabel="可见文本"
        onQueryChange={() => {}}
        onNext={() => {}}
        onPrevious={() => {}}
        onClose={() => {}}
      />,
    );

    const next = screen.getByRole("button", { name: "下一个匹配" });
    expect(next).not.toHaveAttribute("title");
    await user.hover(next);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "下一个匹配（Enter）",
    );
  });
});
