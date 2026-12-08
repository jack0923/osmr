import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "../src/components/ToastHost";
import { dismissToast, notify } from "../src/lib/toast";

describe("toast service", () => {
  beforeEach(() => {
    dismissToast();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a success message with the neutral success class", () => {
    render(<ToastHost />);
    act(() => {
      notify({ kind: "success", message: "已复制" });
    });

    const toast = screen.getByText("已复制").closest("li");
    expect(toast).not.toBeNull();
    expect(toast).toHaveClass("toast-success");
    // Radix 将 role="status" 放在隐藏的播报区(可见 toast 只是装饰层)。
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("renders failures with the danger class and text", () => {
    render(<ToastHost />);
    act(() => {
      notify({ kind: "danger", message: "复制失败" });
    });

    const toast = screen.getByText("复制失败").closest("li");
    expect(toast).toHaveClass("toast-danger");
  });

  it("replaces a visible toast with the latest message", () => {
    render(<ToastHost />);
    act(() => {
      notify({ kind: "success", message: "第一次" });
    });
    act(() => {
      notify({ kind: "success", message: "第二次" });
    });

    expect(screen.queryByText("第一次")).not.toBeInTheDocument();
    expect(screen.getByText("第二次")).toBeInTheDocument();
    expect(document.querySelectorAll("li.toast")).toHaveLength(1);
  });

  it("auto-dismisses after the toast duration", () => {
    render(<ToastHost />);
    act(() => {
      notify({ kind: "success", message: "已复制" });
    });
    expect(screen.getByText("已复制")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.queryByText("已复制")).not.toBeInTheDocument();
  });

  it("renders an optional action and invokes it on click", () => {
    const onClick = vi.fn();
    render(<ToastHost />);
    act(() => {
      notify({
        kind: "success",
        message: "新版本 0.2.0 已就绪",
        durationMs: 8000,
        action: { label: "重启更新", onClick },
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "重启更新" }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("新版本 0.2.0 已就绪")).not.toBeInTheDocument();
  });
});
