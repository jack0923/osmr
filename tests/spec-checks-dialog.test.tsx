import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SpecChecksDialog } from "../src/components/SpecChecksDialog";
import type { SpecCheckResult } from "../src/lib/specChecks";

const RESULTS: SpecCheckResult[] = [
  {
    id: "SL001",
    severity: "error",
    message: "变更缺少 proposal.md。",
    changeKey: "add-search",
    capability: null,
    filePath: "openspec/changes/add-search/tasks.md",
    heading: null,
    snippet: null,
  },
  {
    id: "SL012",
    severity: "warning",
    message: "任务列表未提及本次变更涉及的 capability（search）。",
    changeKey: "add-search",
    capability: null,
    filePath: null,
    heading: null,
    snippet: null,
  },
  {
    id: "SL020",
    severity: "warning",
    message: '规范文本中使用了小写 "must"，应使用大写 RFC 2119 形式。',
    changeKey: "add-search",
    capability: "search",
    filePath: "openspec/changes/add-search/specs/search/spec.md",
    heading: "Requirement: R",
    snippet: null,
  },
  {
    id: "SL023",
    severity: "info",
    message: '规范句中使用了无界数量词 "some"。',
    changeKey: null,
    capability: "search",
    filePath: "openspec/specs/search/spec.md",
    heading: "Requirement: R",
    snippet: null,
  },
];

function renderDialog(
  overrides: Partial<ComponentProps<typeof SpecChecksDialog>> = {},
) {
  const props = {
    open: true,
    status: "ready" as const,
    results: RESULTS,
    error: null,
    hasWorkspace: true,
    onClose: vi.fn(),
    onNavigate: vi.fn(),
    ...overrides,
  };
  const view = render(<SpecChecksDialog {...props} />);
  return { ...view, props };
}

describe("SpecChecksDialog", () => {
  it("shows severity counts in tabs, groups results and displays finding details", () => {
    const { props } = renderDialog();

    const dialog = screen.getByRole("dialog", { name: "规格检查" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveClass("dialog-width-checks", "dialog-checks-stable");
    expect(screen.getByRole("tab", { name: "全部 4" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "错误 1" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "警告 2" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "提示 1" })).toBeInTheDocument();
    expect(screen.queryByText(/共 4 项/)).toBeNull();
    expect(
      screen.getByRole("heading", { name: "变更 add-search" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "规格 search" })).toBeInTheDocument();

    expect(screen.getByText("SL001")).toBeInTheDocument();
    expect(screen.getByText("缺少 proposal")).toBeInTheDocument();
    expect(screen.getByText("变更缺少 proposal.md。")).toBeInTheDocument();
    expect(screen.getByText("位置：add-search / search")).toBeInTheDocument();
    expect(screen.getByText("位置：spec / search")).toBeInTheDocument();
    expect(screen.getByText("错误：")).toBeInTheDocument();
    expect(screen.getAllByText("警告：")).toHaveLength(2);

    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("filters by severity without changing the tab counts", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "错误 1" }));
    expect(screen.getByText("SL001")).toBeInTheDocument();
    expect(screen.queryByText("SL012")).toBeNull();
    expect(screen.queryByText("SL020")).toBeNull();
    expect(screen.queryByText("SL023")).toBeNull();
    expect(screen.getByRole("tab", { name: "全部 4" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "提示 1" }));
    expect(screen.getByText("SL023")).toBeInTheDocument();
    expect(screen.queryByText("SL001")).toBeNull();
  });

  it("filters by text and shows a no-match state", async () => {
    const user = userEvent.setup();
    renderDialog();
    const input = screen.getByRole("searchbox", { name: "筛选检查结果" });

    await user.type(input, "SL020");
    expect(screen.getByText("SL020")).toBeInTheDocument();
    expect(screen.queryByText("SL001")).toBeNull();
    expect(screen.queryByText("SL023")).toBeNull();

    await user.clear(input);
    await user.type(input, "不存在的关键词");
    expect(
      screen.getByRole("heading", { name: "没有匹配的检查结果" }),
    ).toBeInTheDocument();
  });

  it("navigates and closes when clicking a locatable finding", async () => {
    const user = userEvent.setup();
    const { props } = renderDialog();

    await user.click(screen.getByRole("button", { name: /SL001/ }));
    expect(props.onNavigate).toHaveBeenCalledWith(
      "openspec/changes/add-search/tasks.md",
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps non-locatable findings visible without a navigation button", () => {
    renderDialog();
    const message = screen.getByText(
      "任务列表未提及本次变更涉及的 capability（search）。",
    );
    expect(message.closest("button")).toBeNull();
  });

  it("renders empty, loading, error and no-workspace states", () => {
    const empty = renderDialog({ results: [] });
    expect(screen.getByRole("heading", { name: "未发现问题" })).toBeInTheDocument();
    empty.unmount();

    const loading = renderDialog({ status: "loading", results: [] });
    expect(screen.getByRole("heading", { name: "正在检查…" })).toBeInTheDocument();
    loading.unmount();

    const failed = renderDialog({
      status: "error",
      results: [],
      error: "无法读取规格。",
    });
    expect(screen.getByRole("alert")).toHaveTextContent("无法读取规格。");
    failed.unmount();

    renderDialog({ hasWorkspace: false, status: "idle", results: [] });
    expect(screen.getByRole("heading", { name: "尚未打开工作区" })).toBeInTheDocument();
  });

  it("resets filters when reopened and closes from the header button", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderDialog();

    await user.click(screen.getByRole("tab", { name: "错误 1" }));
    expect(screen.queryByText("SL020")).toBeNull();

    rerender(<SpecChecksDialog {...props} open={false} />);
    rerender(<SpecChecksDialog {...props} open />);
    expect(screen.getByRole("tab", { name: "全部 4" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("SL020")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "关闭规格检查" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
