import { readFileSync, readdirSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const APP_CSS = join(ROOT, "src", "styles", "app.css");
const css = readFileSync(APP_CSS, "utf8");

const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/g;
const FAMILY_TOKEN_REF =
  /var\(--(?:jade|amber|danger|ink|paper|surface|line)(?:-[a-z0-9-]+)?\)/g;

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

function findBlockOrNull(source: string, opener: RegExp): Block | null {
  try {
    return findBlock(source, opener);
  } catch {
    return null;
  }
}

function removeBlock(source: string, block: Block): string {
  return source.slice(0, block.start) + source.slice(block.end + 1);
}

function stripTokenDefinitions(source: string): string {
  let result = source;
  for (const opener of [/:root\s*\{/, /\[data-theme[^\]]*\]\s*\{/]) {
    let block = findBlockOrNull(result, opener);
    while (block) {
      result = removeBlock(result, block);
      block = findBlockOrNull(result, opener);
    }
  }
  return result;
}

function parseCustomProperties(block: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

function resolveToken(
  name: string,
  tokens: Map<string, string>,
  seen = new Set<string>(),
): string {
  if (seen.has(name)) throw new Error(`Circular token reference: ${name}`);
  const raw = tokens.get(name);
  if (!raw) throw new Error(`Missing token: ${name}`);

  const reference = /^var\((--[\w-]+)\)$/.exec(raw);
  if (!reference) return raw;

  seen.add(name);
  return resolveToken(reference[1], tokens, seen);
}

function parseHex(value: string): { r: number; g: number; b: number } {
  const match = /^#([0-9a-fA-F]{6})$/.exec(value.trim());
  if (!match) throw new Error(`Expected a six-digit hex color, got: ${value}`);
  const hex = match[1];
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
}

function luminance(value: string): number {
  const { r, g, b } = parseHex(value);
  const channel = (component: number) => {
    const normalized = component / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function collectSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectSourceFiles(path);
    return [path];
  });
}

function assertOnlyCustomProperties(block: string): void {
  const declarations = block
    .split(";")
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration.length > 0);
  const invalid = declarations.filter(
    (declaration) => !declaration.startsWith("--"),
  );
  if (invalid.length > 0) {
    throw new Error(
      `Theme block has non-token declarations: ${invalid.join("; ")}`,
    );
  }
}

const lightRoot = findBlock(css, /:root\s*\{/);
const darkMedia = findBlock(css, /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/);
const darkRoot = findBlock(darkMedia.body, /:root\s*\{/);
const lightTokens = parseCustomProperties(lightRoot.body);
const darkTokens = new Map(lightTokens);
for (const [name, value] of parseCustomProperties(darkRoot.body)) {
  darkTokens.set(name, value);
}

const THEMES = [
  { name: "light", tokens: lightTokens },
  { name: "dark", tokens: darkTokens },
] as const;

const CONTRAST_PAIRS = [
  {
    foreground: "--role-text",
    background: "--role-surface",
    minimum: 4.5,
    label: "body text on surface",
  },
  {
    foreground: "--role-text",
    background: "--role-canvas",
    minimum: 4.5,
    label: "body text on canvas",
  },
  {
    foreground: "--role-text-soft",
    background: "--role-surface",
    minimum: 4.5,
    label: "secondary text on surface",
  },
  {
    foreground: "--role-text-soft",
    background: "--role-canvas",
    minimum: 4.5,
    label: "secondary text on canvas",
  },
  {
    foreground: "--role-primary",
    background: "--role-surface",
    minimum: 4.5,
    label: "links on surface",
  },
  {
    foreground: "--role-notice",
    background: "--role-surface",
    minimum: 4.5,
    label: "notice text on surface",
  },
  {
    foreground: "--role-danger",
    background: "--role-surface",
    minimum: 4.5,
    label: "danger text on surface",
  },
  {
    foreground: "--role-primary-strong",
    background: "--role-primary-soft",
    minimum: 4.5,
    label: "primary badge text",
  },
  {
    foreground: "--role-text-muted",
    background: "--role-canvas",
    minimum: 3,
    label: "muted text on canvas",
  },
  {
    foreground: "--role-text-muted",
    background: "--role-surface-muted",
    minimum: 3,
    label: "muted text on muted surface",
  },
  {
    foreground: "--role-notice",
    background: "--role-notice-soft",
    minimum: 3,
    label: "notice badge text",
  },
  {
    foreground: "--role-danger",
    background: "--role-danger-soft",
    minimum: 4.5,
    label: "danger badge text",
  },
] as const;

describe("visual-style tokens", () => {
  it("defines the semantic role aliases", () => {
    for (const token of [
      "--role-text",
      "--role-text-soft",
      "--role-text-muted",
      "--role-canvas",
      "--role-surface",
      "--role-surface-muted",
      "--role-surface-raised",
      "--role-line",
      "--role-line-strong",
      "--role-primary",
      "--role-primary-strong",
      "--role-primary-soft",
      "--role-notice",
      "--role-notice-soft",
      "--role-notice-strong",
      "--role-danger",
      "--role-danger-soft",
    ]) {
      expect(lightTokens.has(token)).toBe(true);
    }
  });

  describe.each(THEMES)("$name theme contrast", ({ tokens }) => {
    it.each(CONTRAST_PAIRS)(
      "$label meets $minimum:1",
      ({ foreground, background, minimum }) => {
        const ratio = contrast(
          resolveToken(foreground, tokens),
          resolveToken(background, tokens),
        );
        expect(ratio).toBeGreaterThanOrEqual(minimum);
      },
    );
  });
});

describe("visual-style color sources", () => {
  it("keeps raw colors inside token definitions", () => {
    const sourceFiles = collectSourceFiles(join(ROOT, "src")).filter((path) =>
      [".css", ".tsx"].includes(extname(path)),
    );
    const violations: string[] = [];

    for (const path of sourceFiles) {
      const source = readFileSync(path, "utf8");
      const scanned = path.endsWith(".css")
        ? stripTokenDefinitions(source)
        : source;
      const rawColors = scanned.match(RAW_COLOR);
      if (rawColors) {
        violations.push(`${relative(ROOT, path)}: ${rawColors.join(", ")}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("uses role tokens instead of family tokens in component rules", () => {
    const componentCss = stripTokenDefinitions(css);
    expect(componentCss.match(FAMILY_TOKEN_REF)).toBeNull();
  });
});

describe("visual-style reading layout", () => {
  const bodyBlock = findBlock(css, /(?:^|\n)\.markdown-body\s*\{/).body;
  const viewBlock = findBlock(css, /(?:^|\n)\.document-view\s*\{/).body;
  const wideBlock = findBlock(
    css,
    /\.document-view\[data-reading-width="wide"\]\s*\{/,
  ).body;
  const fullBlock = findBlock(
    css,
    /\.document-view\[data-reading-width="full"\]\s*\{/,
  ).body;
  const sheetBlock = findBlock(css, /(?:^|\n)\.document-sheet\s*\{/).body;
  const paperBlock = findBlock(
    css,
    /\.document-sheet\s*>\s*\[data-slot="tabs-content"\]\s*>\s*\.markdown-body\s*\{/,
  ).body;
  const yamlBlock = findBlock(
    css,
    /\.document-view\s*>\s*\.yaml-view-body\s*\{/,
  ).body;
  const narrowBlock = findBlock(
    css,
    /@media\s*\(max-width:\s*980px\)\s*\{/,
  ).body;

  function tokenValue(name: string): string {
    const raw = lightTokens.get(`--${name}`);
    if (!raw) throw new Error(`Token not found: --${name}`);
    return raw.replace(/^var\((--[\w-]+)\)$/, (_, ref) => tokenValue(ref.slice(2)));
  }

  function measureCap(block: string, token: string): number {
    expect(block).toContain(`var(--${token})`);
    const match = /^(\d+)px$/.exec(tokenValue(token));
    if (!match) throw new Error(`Non-pixel reading width token: --${token}`);
    return Number(match[1]);
  }

  it("keeps a generous unitless line height", () => {
    const match = /line-height\s*:\s*([\d.]+)\s*;/.exec(bodyBlock);
    if (match) {
      expect(Number(match[1])).toBeGreaterThanOrEqual(1.6);
    } else {
      expect(bodyBlock).toContain("line-height: var(--reading-line-height)");
      expect(Number(tokenValue("reading-line-height"))).toBeGreaterThanOrEqual(1.6);
    }
  });

  it("caps the comfortable and wide measures", () => {
    const comfortable = measureCap(viewBlock, "reading-width-comfortable");
    const wide = measureCap(wideBlock, "reading-width-wide");

    expect(comfortable).toBeGreaterThan(0);
    expect(wide).toBeGreaterThan(comfortable);
    expect(fullBlock).toContain("calc(100% - var(--reading-page-gutter))");
    expect(sheetBlock).toMatch(/width\s*:\s*var\(--reading-width\)/);
    expect(paperBlock).toMatch(
      /border-top\s*:\s*var\(--accent-rule\)\s+solid\s+var\(--role-primary\)/,
    );
  });

  it("keeps YAML on the full-width measure", () => {
    expect(yamlBlock).toContain("width: calc(100% - var(--reading-page-gutter))");
  });

  it("keeps padding and full-width shrink when the window narrows", () => {
    expect(narrowBlock).toContain(
      "--reading-width: calc(100% - var(--reading-page-gutter-narrow))",
    );
    expect(narrowBlock).toContain("[data-reading-width]");
    expect(narrowBlock).toContain(
      "width: calc(100% - var(--reading-page-gutter-narrow))",
    );
    expect(narrowBlock).toMatch(
      /padding:\s*var\(--reading-pad-narrow-top\)\s+var\(--reading-pad-narrow-inline\)/,
    );
  });
});

describe("visual-style interaction cues", () => {
  it("keeps keyboard focus visible through the primary role", () => {
    const focusBlock = findBlock(css, /:focus-visible\s*\{/).body;
    expect(focusBlock).toContain("var(--role-primary)");
    expect(focusBlock).toMatch(/outline\s*:/);
    expect(focusBlock).not.toMatch(/outline\s*:\s*none/);
  });

  it("honors the reduced motion preference", () => {
    const reducedBlock = findBlock(
      css,
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/,
    ).body;
    expect(reducedBlock).toContain("animation-duration");
    expect(reducedBlock).toContain("transition-duration");
  });
});

describe("visual-style theme blocks", () => {
  it("keeps the dark theme to token overrides", () => {
    const outsideRoot =
      darkMedia.body.slice(0, darkRoot.start) +
      darkMedia.body.slice(darkRoot.end + 1);
    expect(outsideRoot.trim()).toBe("");
    expect(() => assertOnlyCustomProperties(darkRoot.body)).not.toThrow();
  });

  it("rejects non-token declarations inside a theme block", () => {
    expect(() =>
      assertOnlyCustomProperties("--ink: #fff; color: red;"),
    ).toThrow();
  });
});

const ALLOWED_CURSORS = new Set(["default", "pointer", "text"]);

function findBlocks(source: string, opener: RegExp): Block[] {
  const flags = opener.flags.includes("g") ? opener.flags : `${opener.flags}g`;
  const blocks: Block[] = [];
  for (const match of source.matchAll(new RegExp(opener.source, flags))) {
    const open = source.indexOf("{", match.index);
    if (open < 0) continue;
    let depth = 0;
    for (let index = open; index < source.length; index += 1) {
      if (source[index] === "{") depth += 1;
      if (source[index] === "}") {
        depth -= 1;
        if (depth === 0) {
          blocks.push({
            start: match.index,
            end: index,
            body: source.slice(open + 1, index),
          });
          break;
        }
      }
    }
  }
  return blocks;
}

function cursorBlocks(source: string, opener: RegExp): Block[] {
  return findBlocks(source, opener).filter((block) =>
    /cursor\s*:/.test(block.body),
  );
}

describe("visual-style cursor semantics", () => {
  it("uses only default, pointer and text cursors", () => {
    const values = [...css.matchAll(/cursor\s*:\s*([a-zA-Z-]+)/g)].map(
      (match) => match[1],
    );
    expect(values.length).toBeGreaterThan(0);
    expect(values.filter((value) => !ALLOWED_CURSORS.has(value))).toEqual([]);
  });

  it("uses the plain arrow as the global fallback", () => {
    const globalBlocks = cursorBlocks(css, /(?:^|\n)html\s*\{/);
    expect(globalBlocks).toHaveLength(1);
    expect(globalBlocks[0].body).toMatch(/cursor\s*:\s*default/);
  });

  it("falls back to the default arrow on read-only reading surfaces", () => {
    const readingBlocks = cursorBlocks(
      css,
      /\.markdown-body,\s*\.yaml-view-body,\s*\.yaml-text,\s*\.preview-body\s*\{/,
    );
    expect(readingBlocks).toHaveLength(1);
    expect(readingBlocks[0].body).toMatch(/cursor\s*:\s*default/);

    for (const block of findBlocks(
      css,
      /\.(?:markdown-body|yaml-view-body|yaml-text|preview-body)\b/,
    )) {
      expect(block.body).not.toMatch(/cursor\s*:\s*text/);
    }
  });

  it("gives the text cursor to editable controls only", () => {
    const editorBlocks = cursorBlocks(
      css,
      /\.editor-pane\s+\.cm-content\s*\{/,
    );
    expect(editorBlocks).toHaveLength(1);
    expect(editorBlocks[0].body).toMatch(/cursor\s*:\s*text/);

    const inputBlocks = cursorBlocks(
      css,
      /input:not\(\[type="checkbox"\]\):not\(:disabled\)/,
    );
    expect(inputBlocks.length).toBeGreaterThan(0);
    for (const block of inputBlocks) {
      expect(block.body).toMatch(/cursor\s*:\s*text/);
    }
  });

  it("keeps disabled controls on the default arrow", () => {
    const disabledBlocks = findBlocks(css, /:disabled\s*\{/);
    expect(disabledBlocks.length).toBeGreaterThan(0);
    for (const block of disabledBlocks) {
      expect(block.body).toMatch(/cursor\s*:\s*default/);
      expect(block.body).not.toMatch(/cursor\s*:\s*text/);
    }
  });

  it("keeps pointer on clickable links with href and off the editor gutters", () => {
    const linkBlocks = cursorBlocks(css, /\.markdown-body\s+a\[href\]\s*\{/);
    expect(linkBlocks).toHaveLength(1);
    expect(linkBlocks[0].body).toMatch(/cursor\s*:\s*pointer/);
    expect(css).not.toMatch(
      /\.markdown-body\s+a\s*\{[^}]*cursor\s*:\s*pointer/,
    );

    const summaryBlocks = cursorBlocks(css, /\.markdown-body\s+summary\s*\{/);
    expect(summaryBlocks).toHaveLength(1);
    expect(summaryBlocks[0].body).toMatch(/cursor\s*:\s*pointer/);

    const gutterBlocks = cursorBlocks(
      css,
      /\.editor-pane\s+\.cm-gutters\s*\{/,
    );
    expect(gutterBlocks).toHaveLength(1);
    expect(gutterBlocks[0].body).toMatch(/cursor\s*:\s*default/);
  });
});

describe("visual-style text selection", () => {
  it("disables drag selection outside reading content", () => {
    const globalBlocks = findBlocks(css, /(?:^|\n)html\s*\{/);
    expect(globalBlocks).toHaveLength(1);
    expect(globalBlocks[0].body).toMatch(/user-select\s*:\s*none/);
  });

  it("keeps drag selection in reading content and editable controls", () => {
    const readingBlocks = findBlocks(
      css,
      /\.markdown-body,\s*\.yaml-view-body,\s*\.yaml-text,\s*\.preview-body\s*\{/,
    );
    expect(readingBlocks).toHaveLength(1);
    expect(readingBlocks[0].body).toMatch(/user-select\s*:\s*text/);

    const editorBlocks = findBlocks(css, /\.editor-pane\s+\.cm-content\s*\{/);
    expect(editorBlocks).toHaveLength(1);
    expect(editorBlocks[0].body).toMatch(/user-select\s*:\s*text/);

    const inputBlocks = findBlocks(css, /(?:^|\n)input,\s*textarea\s*\{/);
    expect(inputBlocks).toHaveLength(1);
    expect(inputBlocks[0].body).toMatch(/user-select\s*:\s*text/);
  });

  it("tones the selection with the neutral ink pair", () => {
    const selectionBlocks = findBlocks(css, /::selection\s*\{/);
    expect(selectionBlocks).toHaveLength(1);
    expect(selectionBlocks[0].body).toMatch(
      /background\s*:\s*var\(--role-text-soft\)/,
    );
    expect(selectionBlocks[0].body).toMatch(/color\s*:\s*var\(--role-canvas\)/);
    expect(selectionBlocks[0].body).not.toMatch(
      /--role-primary|--role-notice|--role-danger/,
    );
  });
});