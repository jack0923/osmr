import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const APP_CSS = join(ROOT, "src", "styles", "app.css");
const css = readFileSync(APP_CSS, "utf8");

interface Block {
  start: number;
  end: number;
  body: string;
}

function findBlock(source: string, opener: RegExp): Block {
  const match = opener.exec(source);
  if (!match) throw new Error(`Block not found: ${opener}`);
  const open = source.indexOf("{", match.index);
  if (open < 0) throw new Error(`Opening brace not found: ${opener}`);

  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return {
          start: match.index,
          end: index,
          body: source.slice(open + 1, index),
        };
      }
    }
  }

  throw new Error(`Unclosed block: ${opener}`);
}

function stableBlock(): Block {
  return findBlock(css, /(?:^|\n)\.modal--stable\s*\{/);
}

function baseBlock(): Block {
  return findBlock(css, /(?:^|\n)\.modal\s*\{/);
}

function scrollRegionBlock(): Block {
  return findBlock(css, /\.modal--stable\s*>\s*\.modal-body\s*\{/);
}

function headerFooterBlock(): Block {
  return findBlock(
    css,
    /\.modal--stable\s*>\s*\.modal-header\s*,\s*\.modal--stable\s*>\s*\.modal-footer\s*\{/,
  );
}

function heightDeclarations(block: Block): string[] {
  return [...block.body.matchAll(/(?:^|[;\n])\s*height\s*:\s*([^;]+);/g)].map((match) =>
    match[1].trim(),
  );
}

describe("dialog-stability stable height contract", () => {
  it("clamps the stable modal to a fixed, viewport-bounded height", () => {
    const block = stableBlock();
    const heights = heightDeclarations(block);

    // 至少保留 vh 兜底与 dvh 两条固定钳制声明。
    expect(heights.length).toBeGreaterThanOrEqual(2);
    for (const value of heights) {
      expect(value).toMatch(/^min\(\s*\d+px\s*,\s*calc\(/);
      expect(value).not.toContain("auto");
    }
    expect(heights.join(" ")).toContain("100dvh");

    expect(block.body).toMatch(/display\s*:\s*flex/);
    expect(block.body).toMatch(/flex-direction\s*:\s*column/);
  });

  it("reserves the scrollbar gutter on the stable modal", () => {
    expect(stableBlock().body).toMatch(/scrollbar-gutter\s*:\s*stable/);
  });

  it("scrolls overflowing content inside the modal body", () => {
    const block = scrollRegionBlock();
    expect(block.body).toMatch(/flex\s*:\s*1/);
    expect(block.body).toMatch(/min-height\s*:\s*0/);
    expect(block.body).toMatch(/overflow-y\s*:\s*auto/);
    expect(block.body).toMatch(/scrollbar-gutter\s*:\s*stable/);
  });

  it("keeps the base modal content-sized for single-view dialogs", () => {
    expect(heightDeclarations(baseBlock())).toEqual([]);
  });

  it("prevents the stable modal itself from scrolling", () => {
    expect(stableBlock().body).toMatch(/overflow\s*:\s*hidden/);
  });

  it("pins the header and footer outside the scroll area", () => {
    expect(headerFooterBlock().body).toMatch(/flex-shrink\s*:\s*0/);
  });

  it("wires the app dialogs with header, body and footer", () => {
    for (const file of ["SettingsDialog.tsx", "WorkspacePicker.tsx"]) {
      const source = readFileSync(join(ROOT, "src", "components", file), "utf8");
      for (const token of [
        "modal--stable",
        "modal-header",
        "modal-body",
        "modal-footer",
      ]) {
        expect(source).toContain(token);
      }
    }
  });

  it("does not reintroduce whole-dialog scrolling", () => {
    for (const opener of [
      /(?:^|\n)\.settings-dialog\s*\{/,
      /(?:^|\n)\.workspace-picker\s*\{/,
    ]) {
      expect(findBlock(css, opener).body).not.toMatch(/overflow(?:-y)?\s*:\s*auto/);
    }
  });
});

describe("settings grouped layout contract", () => {
  it("caps the settings dialog width", () => {
    const settings = findBlock(css, /(?:^|\n)\.settings-dialog\s*\{/);
    expect(settings.body).toMatch(/width\s*:\s*min\(760px,\s*100%\)/);
  });

  it("keeps a fixed rail and flexible content column", () => {
    const tabs = findBlock(css, /(?:^|\n)\.tabs\s*\{/);
    expect(tabs.body).toMatch(
      /grid-template-columns\s*:\s*var\(--tabs-rail-width,\s*148px\)\s+minmax\(0,\s*1fr\)/,
    );

    const rail = findBlock(css, /(?:^|\n)\.tabs-list\s*\{/);
    expect(rail.body).toMatch(/position\s*:\s*sticky/);
    expect(rail.body).toMatch(/top\s*:\s*0/);
  });
});
