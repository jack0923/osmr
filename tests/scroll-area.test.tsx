import { useRef, useState } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button, ScrollArea } from "../src/components/ui";

const themeCss = readFileSync(
  join(process.cwd(), "src", "styles", "ui-theme.css"),
  "utf8",
);

function Harness() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  return (
    <div>
      <Button type="button" onClick={() => setVisible((value) => !value)}>
        切换
      </Button>
      <ScrollArea
        viewportRef={viewportRef}
        className="h-40 w-60"
        hidden={!visible}
      >
        <div data-testid="scroll-content">内容</div>
      </ScrollArea>
    </div>
  );
}

describe("ScrollArea", () => {
  it("exposes root, viewport, scrollbar and thumb slots with viewport ref", () => {
    const viewportRef = { current: null as HTMLDivElement | null };
    render(
      <ScrollArea ref={viewportRef} type="always" className="h-40 w-60">
        <div data-testid="scroll-content">内容</div>
      </ScrollArea>,
    );

    const root = document.querySelector('[data-slot="scroll-area"]');
    const viewport = document.querySelector('[data-slot="scroll-area-viewport"]');
    expect(root).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(viewportRef.current).toBe(viewport);
    expect(viewport).toHaveAttribute("data-radix-scroll-area-viewport");
    expect(document.querySelectorAll('[data-slot="scroll-area-scrollbar"]')).toHaveLength(2);
    expect(
      readFileSync(join(process.cwd(), "src", "components", "ui", "scroll-area.tsx"), "utf8"),
    ).toContain('data-slot="scroll-area-thumb"');
    expect(viewport).toContainElement(screen.getByTestId("scroll-content"));
    expect(screen.getByTestId("scroll-content").parentElement?.parentElement).toBe(viewport);
  });

  it("keeps scrollbars discoverable with auto type and exports ScrollBar", () => {
    const source = readFileSync(
      join(process.cwd(), "src", "components", "ui", "scroll-area.tsx"),
      "utf8",
    );
    expect(source).toContain('type = "auto"');
    expect(source).toContain("export { ScrollArea, ScrollBar }");
  });

  it("preserves viewport scrollTop when hidden and shown again", () => {
    const viewportRef = { current: null as HTMLDivElement | null };
    function Toggle({ initial }: { initial: boolean }) {
      const [visible, setVisible] = useState(initial);
      return (
        <div>
          <button type="button" onClick={() => setVisible((value) => !value)}>
            切换
          </button>
          <ScrollArea
            viewportRef={viewportRef}
            className="h-40 w-60"
            hidden={!visible}
          >
            <div>内容</div>
          </ScrollArea>
        </div>
      );
    }
    render(<Toggle initial />);
    const viewport = viewportRef.current;
    expect(viewport).not.toBeNull();
    if (!viewport) return;
    viewport.scrollTop = 120;
    expect(viewport.scrollTop).toBe(120);

    fireEvent.click(screen.getByRole("button", { name: "切换" }));
    expect(viewport.scrollTop).toBe(120);
    fireEvent.click(screen.getByRole("button", { name: "切换" }));
    expect(viewport.scrollTop).toBe(120);
  });

  it("overrides Radix viewport inner table wrapper for flex/grid children", () => {
    expect(themeCss).toMatch(
      /\[data-slot="scroll-area-viewport"\]\s*>\s*div\s*\{[^}]*display:\s*block\s*!important;[^}]*min-width:\s*0\s*!important;/,
    );
  });

  it("toggle harness renders", () => {
    render(<Harness />);
    expect(screen.getByTestId("scroll-content")).toBeInTheDocument();
  });
});
