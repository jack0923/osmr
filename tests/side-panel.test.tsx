import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "../src/components/ui";
import { SidePanel } from "../src/components/SidePanel";
import { useSidePanel } from "../src/components/useSidePanel";

function Harness() {
  const panel = useSidePanel<"first" | "second">();
  return (
    <>
      <Button onClick={(event) => panel.show("first", event.currentTarget)}>
        第一项
      </Button>
      <Button onClick={(event) => panel.show("second", event.currentTarget)}>
        第二项
      </Button>
      {panel.open && panel.content ? (
        <SidePanel id="panel" title="面板" onClose={panel.close}>
          <p>{panel.content}</p>
        </SidePanel>
      ) : null}
    </>
  );
}

describe("generic side panel", () => {
  it("switches content while open and restores focus to the latest opener on close", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "第一项" }));
    const panel = screen.getByRole("complementary", { name: "面板" });
    expect(within(panel).getByText("first")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "第二项" }));
    expect(within(panel).getByText("second")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "关闭面板" }));
    expect(screen.queryByRole("complementary", { name: "面板" })).toBeNull();
    expect(screen.getByRole("button", { name: "第二项" })).toHaveFocus();
  });
});
