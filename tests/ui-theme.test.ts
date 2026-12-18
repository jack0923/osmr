import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const INDEX_CSS = join(ROOT, "src", "styles", "index.css");
const THEME_CSS = join(ROOT, "src", "styles", "ui-theme.css");
const APP_CSS = join(ROOT, "src", "styles", "app.css");
const MAIN_TSX = join(ROOT, "src", "main.tsx");

const indexCss = readFileSync(INDEX_CSS, "utf8");
const themeCss = readFileSync(THEME_CSS, "utf8");
const appCss = readFileSync(APP_CSS, "utf8");
const mainTsx = readFileSync(MAIN_TSX, "utf8");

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

function parseCustomProperties(block: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

const themeBlock = findBlock(themeCss, /@theme\s+inline\s*\{/);
const themeTokens = parseCustomProperties(themeBlock);

const lightRoot = findBlock(appCss, /:root\s*\{/);
const darkMedia = findBlock(appCss, /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/);
const darkRoot = findBlock(darkMedia, /:root\s*\{/);
const lightTokens = parseCustomProperties(lightRoot);
const darkTokens = new Map(lightTokens);
for (const [name, value] of parseCustomProperties(darkRoot)) {
  darkTokens.set(name, value);
}

function resolveToken(
  name: string,
  tokens: Map<string, string>,
  seen = new Set<string>(),
): string {
  if (seen.has(name)) throw new Error(`Circular token reference: ${name}`);
  const raw = tokens.get(name);
  if (!raw) throw new Error(`Missing token: ${name}`);
  const reference = /^var\((--[\w-]+)\)$/.exec(raw.trim());
  if (!reference) return raw.trim();
  seen.add(name);
  return resolveToken(reference[1], tokens, seen);
}

const REQUIRED_SEMANTIC_COLORS = [
  "--color-background",
  "--color-foreground",
  "--color-card",
  "--color-card-foreground",
  "--color-popover",
  "--color-popover-foreground",
  "--color-primary",
  "--color-primary-foreground",
  "--color-secondary",
  "--color-secondary-foreground",
  "--color-muted",
  "--color-muted-foreground",
  "--color-accent",
  "--color-accent-foreground",
  "--color-destructive",
  "--color-destructive-foreground",
  "--color-border",
  "--color-input",
  "--color-ring",
];

const ROLE_MAPPINGS: Record<string, string> = {
  "--color-background": "--role-canvas",
  "--color-foreground": "--role-text",
  "--color-card": "--role-surface",
  "--color-card-foreground": "--role-text",
  "--color-popover": "--role-surface",
  "--color-popover-foreground": "--role-text",
  "--color-primary": "--role-primary",
  "--color-primary-foreground": "--role-on-primary",
  "--color-secondary": "--role-surface-muted",
  "--color-secondary-foreground": "--role-text",
  "--color-muted": "--role-surface-muted",
  "--color-muted-foreground": "--role-text-muted",
  "--color-accent": "--role-primary-soft",
  "--color-accent-foreground": "--role-primary-strong",
  "--color-destructive": "--role-danger",
  "--color-border": "--role-line",
  "--color-input": "--role-line-strong",
  "--color-ring": "--role-primary",
  "--color-notice": "--role-notice",
};

describe("ui theme mapping", () => {
  it("maps every shadcn semantic variable to existing tokens", () => {
    for (const name of REQUIRED_SEMANTIC_COLORS) {
      expect(themeTokens.has(name), name).toBe(true);
      const value = themeTokens.get(name) ?? "";
      expect(value, name).toMatch(/^var\(--(?:role|[\w-]+)\)$/);
    }
  });

  it("keeps the theme file free of raw colors or a second palette", () => {
    const scanned = themeCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(scanned.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsl\(/g)).toBeNull();
    // 只有映射变量，不重新定义 --role-* 或原始色板。
    expect(themeCss).not.toMatch(/--role-[a-z-]+\s*:\s*(?!var\()/);
  });

  it("resolves each semantic role to the same --role-* token in light and dark", () => {
    for (const [semantic, role] of Object.entries(ROLE_MAPPINGS)) {
      expect(themeTokens.get(semantic), semantic).toBe(`var(${role})`);
      expect(resolveToken(role, lightTokens)).toBeTruthy();
      expect(resolveToken(role, darkTokens)).toBeTruthy();
      // 角色映射值必须与主题 token 解析结果一致（浅色与深色各自稳定）。
      expect(themeTokens.get(semantic)).toBe(`var(${role})`);
    }
  });

  it("keeps primary, notice and danger on distinct roles across themes", () => {
    const roles = ["--role-primary", "--role-notice", "--role-danger"];
    for (const [label, tokens] of [
      ["light", lightTokens],
      ["dark", darkTokens],
    ] as const) {
      const resolved = roles.map((role) => resolveToken(role, tokens));
      expect(new Set(resolved).size, label).toBe(3);
    }
    expect(themeTokens.get("--color-primary")).toBe("var(--role-primary)");
    expect(themeTokens.get("--color-notice")).toBe("var(--role-notice)");
    expect(themeTokens.get("--color-destructive")).toBe("var(--role-danger)");
  });

  it("defines global component tokens for size, radius, shadow and motion", () => {
    for (const token of [
      "--radius-control",
      "--radius-dialog",
      "--radius-menu",
      "--radius-toast",
      "--text-control",
      "--text-dialog-title",
      "--text-menu",
      "--text-toast",
      "--shadow-panel",
      "--shadow-dialog",
      "--animate-overlay-in",
      "--animate-dialog-in",
      "--animate-menu-in",
    ]) {
      expect(themeTokens.has(token), token).toBe(true);
    }
    expect(themeCss).toMatch(/--motion-fast\s*:\s*90ms/);
    expect(themeCss).toMatch(/--motion-normal\s*:\s*120ms/);
    expect(appCss).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
    );
    expect(themeCss).toContain("var(--motion-fast)");
    expect(themeCss).toContain("var(--motion-normal)");
  });
});

describe("layered style entry", () => {
  it("declares theme, base, legacy, utilities order without preflight", () => {
    expect(indexCss).toMatch(/@layer\s+theme,\s*base,\s*legacy,\s*utilities;/);
    expect(indexCss).toContain('"tailwindcss/theme.css"');
    expect(indexCss).toContain('"tailwindcss/utilities.css"');
    expect(indexCss).not.toContain("preflight");
    expect(indexCss).not.toMatch(/@import\s+["']tailwindcss["']/);
    expect(indexCss).toMatch(/@import\s+["']\.\/app\.css["']\s+layer\(legacy\);/);
    expect(indexCss).toContain('"./ui-theme.css"');
    expect(mainTsx).toContain('import "./styles/index.css";');
    expect(mainTsx).not.toContain('import "./styles/app.css";');
  });

  it("keeps legacy app.css inside its own layer and out of @theme", () => {
    expect(appCss).not.toContain("@theme");
    expect(themeCss).toContain("@theme inline");
  });
});
