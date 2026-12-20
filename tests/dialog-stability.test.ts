import { createElement } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../src/components/ui/dialog";

const ROOT = process.cwd();
const THEME_CSS = join(ROOT, "src", "styles", "ui-theme.css");
const DIALOG_TSX = join(ROOT, "src", "components", "ui", "dialog.tsx");
const SCROLL_AREA_TSX = join(
  ROOT,
  "src",
  "components",
  "ui",
  "scroll-area.tsx",
);
const TABS_TSX = join(ROOT, "src", "components", "ui", "tabs.tsx");
const APP_TABS_TSX = join(ROOT, "src", "components", "Tabs.tsx");
const themeCss = readFileSync(THEME_CSS, "utf8");
const dialogTsx = readFileSync(DIALOG_TSX, "utf8");
const scrollAreaTsx = readFileSync(SCROLL_AREA_TSX, "utf8");
const tabsTsx = readFileSync(TABS_TSX, "utf8");
const appTabsTsx = readFileSync(APP_TABS_TSX, "utf8");

function themeToken(name: string): string {
  const match = new RegExp(`--${name}\\s*:\\s*([^;]+);`).exec(themeCss);
  if (!match) throw new Error(`Token not found: --${name}`);
  return match[1].trim();
}

describe("dialog-stability token contract", () => {
  it("keeps fixed, viewport-bounded dialog dimensions", () => {
    expect(themeToken("dialog-stable-height")).toBe("520px");
    expect(themeToken("dialog-stable-gutter")).toBe("96px");
    expect(themeToken("dialog-settings-width")).toBe("760px");
    expect(themeToken("dialog-picker-width")).toBe("560px");
    expect(themeToken("dialog-checks-width")).toBe("840px");
    expect(themeToken("dialog-checks-height")).toBe("680px");
    expect(themeToken("dialog-max-width")).toBe("460px");
    expect(themeToken("dialog-radius")).toBe("3px");
    expect(themeToken("tabs-rail-width")).toBe("148px");
  });

  it("derives dialog surface and stable layout from tokens", () => {
    expect(themeCss).toMatch(
      /@utility\s+dialog-stable\s*\{[\s\S]*height:\s*min\(\s*var\(--dialog-stable-height\),\s*calc\(100dvh\s*-\s*var\(--dialog-stable-gutter\)\)\s*\)/,
    );
    expect(themeCss).toMatch(
      /@utility\s+dialog-stable\s*\{[\s\S]*display:\s*flex;[\s\S]*flex-direction:\s*column;[\s\S]*overflow:\s*hidden;/,
    );
    expect(themeCss).toMatch(
      /@utility\s+dialog-stable\s*\{[\s\S]*scrollbar-gutter:\s*stable;/,
    );
    expect(themeCss).toMatch(
      /@utility\s+dialog-width-settings\s*\{[\s\S]*var\(--dialog-settings-width\)/,
    );
    expect(themeCss).toMatch(
      /@utility\s+dialog-width-picker\s*\{[\s\S]*var\(--dialog-picker-width\)/,
    );
    expect(themeCss).toMatch(
      /@utility\s+dialog-width-checks\s*\{[\s\S]*var\(--dialog-checks-width\)/,
    );
    expect(themeCss).toMatch(
      /@utility\s+dialog-checks-stable\s*\{[\s\S]*height:\s*min\(\s*var\(--dialog-checks-height\),\s*calc\(100dvh\s*-\s*var\(--dialog-stable-gutter\)\)\s*\)/,
    );
    expect(themeCss).not.toMatch(/@utility\s+dialog-pinned/);
  });
});

describe("dialog component structure contract", () => {
  it("keeps header/footer pinned and body inside a ScrollArea viewport", () => {
    expect(dialogTsx).toContain("dialog-width-settings dialog-stable font-safe");
    expect(dialogTsx).toContain("dialog-width-picker dialog-stable");
    expect(dialogTsx).toContain("dialog-width-checks dialog-checks-stable");
    expect(dialogTsx).toMatch(
      /data-slot="dialog-header"[\s\S]*shrink-0/,
    );
    expect(dialogTsx).toMatch(
      /data-slot="dialog-footer"[\s\S]*shrink-0/,
    );
    expect(dialogTsx).toContain("<ScrollArea");
    expect(dialogTsx).toContain('viewportProps={{ "data-slot": "dialog-body" }}');
    expect(dialogTsx).toContain("showCloseButton");
    expect(dialogTsx).toContain("previousFocusRef");
    expect(scrollAreaTsx).toContain("viewportRef");
    expect(scrollAreaTsx).toContain("data-slot=\"scroll-area-viewport\"");
  });

  it("renders fixed height/width structure with header/footer outside scroll", async () => {
    render(
      createElement(
        Dialog,
        { open: true },
        createElement(
          DialogContent,
          { size: "settings", showCloseButton: false },
          createElement(
            DialogHeader,
            null,
            createElement(DialogTitle, null, "设置"),
          ),
          createElement(DialogBody, null, "正文"),
          createElement(DialogFooter, null, "底栏"),
        ),
      ),
    );

    const dialog = await screen.findByRole("dialog", { name: "设置" });
    expect(dialog).toHaveClass("dialog-width-settings", "dialog-stable");
    const header = dialog.querySelector('[data-slot="dialog-header"]');
    const footer = dialog.querySelector('[data-slot="dialog-footer"]');
    const body = dialog.querySelector('[data-slot="dialog-body"]');
    const scrollArea = dialog.querySelector('[data-slot="scroll-area"]');
    await waitFor(() => expect(scrollArea).not.toBeNull());
    expect(body).not.toBeNull();
    expect(scrollArea?.contains(body as Node)).toBe(true);
    expect(header?.closest('[data-slot="scroll-area"]')).toBeNull();
    expect(footer?.closest('[data-slot="scroll-area"]')).toBeNull();
    expect(body?.closest('[data-slot="scroll-area"]')).toBe(scrollArea);
    expect(header).toHaveClass("shrink-0");
    expect(footer).toHaveClass("shrink-0");
  });
});

describe("settings split tabs layout contract", () => {
  it("keeps a fixed rail and flexible content column via tokens", () => {
    expect(appTabsTsx).toContain('layout="split"');
    expect(appTabsTsx).not.toContain("tabs-grid");
    expect(tabsTsx).toContain('data-layout={layout === "split" ? "split" : undefined}');
    expect(tabsTsx).toContain("sticky top-0");
    expect(tabsTsx).toContain("flex-col");
    expect(themeCss).toMatch(
      /\[data-slot="tabs"\]\[data-layout="split"\]\s*\{[\s\S]*grid-template-columns:\s*var\(--tabs-rail-width\)\s+minmax\(0,\s*1fr\);/,
    );
  });
});
