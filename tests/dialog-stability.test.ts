import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const THEME_CSS = join(ROOT, "src", "styles", "ui-theme.css");
const DIALOG_TSX = join(ROOT, "src", "components", "ui", "dialog.tsx");
const TABS_TSX = join(ROOT, "src", "components", "ui", "tabs.tsx");
const themeCss = readFileSync(THEME_CSS, "utf8");
const dialogTsx = readFileSync(DIALOG_TSX, "utf8");
const tabsTsx = readFileSync(TABS_TSX, "utf8");

function findBlock(source: string, opener: RegExp): string {
  const match = opener.exec(source);
  if (!match) throw new Error(`Block not found: ${opener}`);
  const open = source.indexOf("{", match.index);
  if (open < 0) throw new Error(`Opening brace not found: ${opener}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`Unclosed block: ${opener}`);
}

function utilityBody(name: string): string {
  return findBlock(themeCss, new RegExp(`@utility\\s+${name}\\s*\\{`));
}

function themeToken(name: string): string {
  const match = new RegExp(`--${name}\\s*:\\s*([^;]+);`).exec(themeCss);
  if (!match) throw new Error(`Token not found: --${name}`);
  return match[1].trim();
}

function sourceOf(file: string): string {
  return readFileSync(join(ROOT, "src", "components", file), "utf8");
}

describe("dialog-stability stable height contract", () => {
  it("clamps the stable dialog to a fixed, viewport-bounded height", () => {
    const body = utilityBody("dialog-stable");
    const heights = [...body.matchAll(/(?:^|[;\n])\s*height\s*:\s*([^;]+);/g)].map(
      (match) => match[1].trim(),
    );

    expect(heights.length).toBeGreaterThanOrEqual(2);
    for (const value of heights) {
      expect(value).toMatch(/^min\(\s*var\(--dialog-stable-height\),\s*calc\(/);
      expect(value).not.toContain("auto");
    }
    expect(heights.join(" ")).toContain("100dvh");
    expect(heights.join(" ")).toContain("100vh");
    expect(themeToken("dialog-stable-height")).toBe("520px");
    expect(themeToken("dialog-stable-gutter")).toBe("96px");

    expect(body).toMatch(/display\s*:\s*flex/);
    expect(body).toMatch(/flex-direction\s*:\s*column/);
  });

  it("reserves the scrollbar gutter on the stable dialog", () => {
    expect(utilityBody("dialog-stable")).toMatch(/scrollbar-gutter\s*:\s*stable/);
  });

  it("scrolls overflowing content inside the dialog body", () => {
    const body = utilityBody("dialog-body");
    expect(body).toMatch(/flex\s*:\s*1/);
    expect(body).toMatch(/min-height\s*:\s*0/);
    expect(body).toMatch(/overflow-y\s*:\s*auto/);
    expect(body).toMatch(/scrollbar-gutter\s*:\s*stable/);
  });

  it("keeps the default dialog content-sized for single-view dialogs", () => {
    expect(dialogTsx).toContain('default: "dialog-width-default"');
    const widthBody = utilityBody("dialog-width-default");
    expect(widthBody).not.toMatch(/height\s*:/);
    expect(widthBody).not.toContain("dialog-stable");
  });

  it("prevents the stable dialog itself from scrolling", () => {
    const body = utilityBody("dialog-stable");
    expect(body).toMatch(/overflow\s*:\s*hidden/);
    expect(body).not.toMatch(/overflow(?:-y)?\s*:\s*auto/);
  });

  it("pins the header and footer outside the scroll area", () => {
    expect(utilityBody("dialog-pinned")).toMatch(/flex-shrink\s*:\s*0/);
    expect(sourceOf("SettingsDialog.tsx")).toContain(
      'className="settings-header dialog-pinned"',
    );
    expect(sourceOf("SettingsDialog.tsx")).toContain(
      'className="settings-footer dialog-pinned"',
    );
    expect(sourceOf("WorkspacePicker.tsx")).toContain(
      'className="picker-header dialog-pinned"',
    );
  });

  it("wires the app dialogs with header, body and footer", () => {
    const settings = sourceOf("SettingsDialog.tsx");
    for (const token of [
      'size="settings"',
      "<DialogBody",
      "settings-header",
      "settings-footer",
    ]) {
      expect(settings).toContain(token);
    }
    const picker = sourceOf("WorkspacePicker.tsx");
    for (const token of [
      'size="picker"',
      "<DialogBody",
      "picker-header",
      "picker-actions",
      "picker-remote-actions",
    ]) {
      expect(picker).toContain(token);
    }
  });

  it("does not reintroduce whole-dialog scrolling", () => {
    expect(utilityBody("dialog-surface")).not.toMatch(/overflow(?:-y)?\s*:\s*auto/);
    expect(dialogTsx).toMatch(/settings:\s*"dialog-width-settings dialog-stable font-safe"/);
    expect(dialogTsx).toMatch(/picker:\s*"dialog-width-picker dialog-stable gap-2\.5"/);
  });
});

describe("settings grouped layout contract", () => {
  it("caps the settings dialog width", () => {
    expect(themeToken("dialog-settings-width")).toBe("760px");
    expect(utilityBody("dialog-width-settings")).toMatch(
      /width\s*:\s*min\(var\(--dialog-settings-width\),\s*calc\(/,
    );
    expect(themeToken("dialog-picker-width")).toBe("560px");
    expect(themeToken("dialog-max-width")).toBe("460px");
    expect(themeToken("dialog-radius")).toBe("3px");
  });

  it("keeps a fixed rail and flexible content column", () => {
    expect(themeToken("tabs-rail-width")).toBe("148px");
    expect(utilityBody("tabs-grid")).toMatch(
      /grid-template-columns\s*:\s*var\(--tabs-rail-width\)\s+minmax\(0,\s*1fr\)/,
    );
    expect(tabsTsx).toContain("sticky top-0");
    expect(tabsTsx).toContain("flex-col");
  });
});
