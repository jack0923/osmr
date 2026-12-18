import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "../src/components/EmptyState";

describe("EmptyState with official Empty primitives", () => {
  it("keeps status role and heading semantics with description and action", () => {
    render(
      <EmptyState
        kind="welcome"
        title="打开工作区或文件开始阅读"
        description="本地优先。"
        action={
          <button type="button" onClick={() => {}}>
            打开
          </button>
        }
      />,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("data-slot", "empty");
    expect(status).toHaveAttribute("data-kind", "welcome");
    const heading = screen.getByRole("heading", {
      level: 2,
      name: "打开工作区或文件开始阅读",
    });
    expect(heading).toHaveAttribute("data-slot", "empty-title");
    expect(screen.getByText("本地优先。")).toHaveAttribute(
      "data-slot",
      "empty-description",
    );
    expect(screen.getByRole("button", { name: "打开" })).toBeInTheDocument();
    expect(status.querySelector('[data-slot="empty-icon"]')).not.toBeNull();
    expect(status.querySelector('[data-slot="empty-content"]')).not.toBeNull();
  });

  it.each([
    ["welcome"],
    ["empty"],
    ["error"],
    ["prompt"],
  ] as const)("renders the %s icon inside EmptyMedia", (kind) => {
    render(<EmptyState kind={kind} title={`${kind} title`} />);
    const media = screen
      .getByRole("status")
      .querySelector('[data-slot="empty-icon"]');
    expect(media).not.toBeNull();
    expect(media?.querySelector("svg")).not.toBeNull();
    expect(
      screen.getByRole("heading", { level: 2, name: `${kind} title` }),
    ).toBeInTheDocument();
  });

  it.each([["loading"], ["scanning"]] as const)(
    "uses Spinner for %s without duplicate status announcements",
    (kind) => {
      render(<EmptyState kind={kind} title={`${kind} title`} />);
      const spinner = screen.getByRole("status").querySelector("svg");
      expect(spinner).not.toBeNull();
      expect(spinner).toHaveAttribute("data-slot", "spinner");
      expect(spinner).toHaveAttribute("aria-hidden", "true");
      expect(spinner).toHaveClass("animate-spin");
      expect(screen.getAllByRole("status")).toHaveLength(1);
    },
  );

  it("marks error media with destructive tone", () => {
    render(<EmptyState kind="error" title="无法打开" description="失败" />);
    const media = screen
      .getByRole("status")
      .querySelector('[data-slot="empty-icon"]');
    expect(media).toHaveClass("text-destructive");
  });
});
