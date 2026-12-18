import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ReadingWidthControl } from "../src/components/ReadingWidthControl";

describe("reading width control", () => {
  it("renders the three presets with the current one pressed", () => {
    render(<ReadingWidthControl value="comfortable" onChange={() => {}} />);

    const group = screen.getByRole("radiogroup", { name: "阅读宽度" });
    expect(within(group).getByRole("radio", { name: "舒适" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(group).getByRole("radio", { name: "较宽" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(within(group).getByRole("radio", { name: "全宽" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("reports the clicked preset", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ReadingWidthControl value="comfortable" onChange={onChange} />);

    await user.click(screen.getByRole("radio", { name: "全宽" }));

    expect(onChange).toHaveBeenCalledWith("full");
  });

  it("keeps native keyboard focus and activation", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ReadingWidthControl value="comfortable" onChange={onChange} />);

    await user.tab();
    const first = screen.getByRole("radio", { name: "舒适" });
    expect(first).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("comfortable");
  });
});
