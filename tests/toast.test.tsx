import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "../src/components/ToastHost";
import { dismissToast, notify } from "../src/lib/toast";

function showToast(input: Parameters<typeof notify>[0]) {
  act(() => {
    notify(input);
  });
  act(() => {
    vi.advanceTimersByTime(0);
  });
}

describe("toast service", () => {
  beforeEach(() => {
    dismissToast();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.advanceTimersByTime(300);
    dismissToast();
    vi.useRealTimers();
  });

  it("renders a success message with the neutral success class", () => {
    render(<ToastHost />);
    showToast({ kind: "success", message: "已复制" });

    const toast = screen.getByText("已复制").closest("li");
    expect(toast).not.toBeNull();
    expect(toast).toHaveClass("toast-success");
    expect(toast).toHaveAttribute("data-sonner-toast");
    expect(toast).toHaveAttribute("data-styled", "true");
    const toaster = document.querySelector("[data-sonner-toaster]");
    expect(toaster?.getAttribute("style")).toContain("--toast-max-width");
    expect(toaster?.getAttribute("style")).not.toContain("--toast-width");
    // Sonner 使用 aria-live 播报容器播报新增提示。
    expect(screen.getByLabelText("通知")).toHaveAttribute("aria-live", "polite");
  });

  it("renders failures with the danger class and text", () => {
    render(<ToastHost />);
    showToast({ kind: "danger", message: "复制失败" });

    const toast = screen.getByText("复制失败").closest("li");
    expect(toast).toHaveClass("toast-danger");
    expect(toast).toHaveAttribute("data-type", "error");
    expect(toast).toHaveAttribute("data-styled", "true");
  });

  it("replaces a visible toast with the latest message", () => {
    render(<ToastHost />);
    showToast({ kind: "success", message: "第一次" });
    showToast({ kind: "success", message: "第二次" });

    expect(screen.queryByText("第一次")).not.toBeInTheDocument();
    expect(screen.getByText("第二次")).toBeInTheDocument();
    expect(document.querySelectorAll("li.toast")).toHaveLength(1);
  });

  it("keeps a single toast slot across rapid notifications", () => {
    render(<ToastHost />);
    showToast({ kind: "success", message: "第一条" });
    showToast({ kind: "danger", message: "第二条" });
    showToast({ kind: "success", message: "第三条" });

    expect(screen.queryByText("第一条")).not.toBeInTheDocument();
    expect(screen.queryByText("第二条")).not.toBeInTheDocument();
    expect(screen.getByText("第三条")).toBeInTheDocument();
    const toasts = document.querySelectorAll("li.toast");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveClass("toast-success");
  });

  it("auto-dismisses after the toast duration", () => {
    render(<ToastHost />);
    showToast({ kind: "success", message: "已复制" });
    expect(screen.getByText("已复制")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.queryByText("已复制")).not.toBeInTheDocument();
  });

  it("renders an optional action and invokes it on click", () => {
    const onClick = vi.fn();
    render(<ToastHost />);
    showToast({
      kind: "success",
      message: "新版本 0.2.0 已就绪",
      durationMs: 8000,
      action: { label: "重启更新", onClick },
    });

    fireEvent.click(screen.getByRole("button", { name: "重启更新" }));

    expect(onClick).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByText("新版本 0.2.0 已就绪")).not.toBeInTheDocument();
  });
});
