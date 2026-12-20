import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (...parts: string[]) =>
  readFileSync(join(ROOT, "src", "styles", ...parts), "utf8");
const readComp = (...parts: string[]) =>
  readFileSync(join(ROOT, "src", "components", ...parts), "utf8");

const indexCss = read("index.css");
const themeCss = read("ui-theme.css");
const appCss = read("app.css");
const mainTsx = readComp("../main.tsx");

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
const baseLayer = findBlock(themeCss, /@layer\s+base\s*\{/);
const themeRoot = findBlock(baseLayer, /:root\s*\{/);
const themeRootTokens = parseCustomProperties(themeRoot);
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
  "--color-destructive-foreground": "--role-on-primary",
  "--color-border": "--role-line",
  "--color-input": "--role-line-strong",
  "--color-ring": "--role-primary",
  "--color-notice": "--role-notice",
};

describe("ui theme mapping", () => {
  it("maps shadcn semantic variables to existing role tokens", () => {
    for (const [semantic, role] of Object.entries(ROLE_MAPPINGS)) {
      expect(themeTokens.get(semantic), semantic).toBe(`var(${role})`);
    }
    for (const name of [
      "--color-destructive-soft",
      "--color-notice-soft",
      "--color-notice-strong",
      "--color-surface",
      "--color-surface-muted",
      "--color-surface-raised",
      "--color-line",
      "--color-line-strong",
    ]) {
      expect(themeTokens.has(name), name).toBe(true);
    }
  });

  it("keeps the theme control plane free of raw colors or a second palette", () => {
    const scanned = themeCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(scanned.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g)).toBeNull();
    expect(themeCss).not.toMatch(/--role-[a-z-]+\s*:\s*(?!var\()/);
    expect(themeCss).not.toMatch(/--color-(?:stone|zinc|neutral|gray|slate)\b/);
  });

  it("resolves each semantic role in light and dark themes", () => {
    for (const [semantic, role] of Object.entries(ROLE_MAPPINGS)) {
      expect(themeTokens.get(semantic), semantic).toBe(`var(${role})`);
      expect(resolveToken(role, lightTokens)).toBeTruthy();
      expect(resolveToken(role, darkTokens)).toBeTruthy();
    }
  });

  it("keeps primary, notice and danger on distinct roles across themes", () => {
    for (const [label, tokens] of [
      ["light", lightTokens],
      ["dark", darkTokens],
    ] as const) {
      const resolved = ["--role-primary", "--role-notice", "--role-danger"].map(
        (role) => resolveToken(role, tokens),
      );
      expect(new Set(resolved).size, label).toBe(3);
    }
    expect(themeTokens.get("--color-primary")).toBe("var(--role-primary)");
    expect(themeTokens.get("--color-notice")).toBe("var(--role-notice)");
    expect(themeTokens.get("--color-destructive")).toBe("var(--role-danger)");
  });

  it("defines the official v4 theme vocabulary mapped to project tokens", () => {
    for (const token of [
      "--radius-xs",
      "--radius-sm",
      "--radius-md",
      "--radius-lg",
      "--radius-xl",
      "--shadow-xs",
      "--shadow-sm",
      "--shadow-md",
      "--shadow-lg",
      "--shadow-xl",
      "--tracking-tighter",
      "--tracking-tight",
      "--tracking-normal",
      "--tracking-wide",
      "--tracking-wider",
      "--tracking-widest",
      "--leading-tight",
      "--leading-snug",
      "--leading-normal",
      "--leading-relaxed",
      "--text-xs",
      "--text-sm",
      "--text-base",
      "--text-lg",
      "--font-sans",
      "--font-mono",
    ]) {
      expect(themeTokens.has(token), token).toBe(true);
    }
    for (const token of [
      "--radius-sm",
      "--radius-md",
      "--radius-lg",
      "--radius-xl",
      "--shadow-xs",
      "--shadow-md",
      "--shadow-xl",
    ]) {
      expect(themeTokens.get(token)).toMatch(/^var\(--[\w-]+\)$/);
    }
    for (const token of [
      "--motion-fast",
      "--motion-normal",
      "--control-height",
      "--dialog-stable-height",
      "--dialog-settings-width",
      "--dialog-picker-width",
      "--tabs-rail-width",
    ]) {
      expect(themeRootTokens.has(token), token).toBe(true);
    }
    expect(themeCss).not.toMatch(/@keyframes\s+(?:overlay-in|dialog-in|menu-in)/);
    expect(themeCss).not.toContain("--animate-overlay-in");
    expect(themeCss).not.toContain("--animate-dialog-in");
    expect(themeCss).not.toContain("--animate-menu-in");
  });

  it("keeps reduced motion and drives icon stroke from the provider", () => {
    expect(appCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(appCss).toContain("var(--motion-reduced)");
    // lucide emits stroke-width itself (absoluteStrokeWidth via LucideProvider);
    // a CSS override would beat the presentation attribute, so it must be absent.
    expect(themeCss).not.toMatch(/svg\.lucide\s*\{[^}]*stroke-width/);
    expect(mainTsx).toMatch(/<LucideProvider[^>]*absoluteStrokeWidth/);
    expect(mainTsx).toMatch(/<LucideProvider[^>]*size=\{16\}/);
  });

  it("uses only the kept component-layer utilities", () => {
    const utilities = [
      ...themeCss.matchAll(/@utility\s+([\w-]+)\s*\{/g),
    ].map((match) => match[1]);
    expect(utilities.sort()).toEqual(
      [
        "dialog-checks-stable",
        "dialog-padding",
        "dialog-stable",
        "dialog-surface",
        "dialog-width-checks",
        "dialog-width-default",
        "dialog-width-picker",
        "dialog-width-settings",
        "popover-width",
        "select-content-width",
      ].sort(),
    );
  });
});

describe("component layer contracts", () => {
  const files = {
    button: readComp("ui", "button.tsx"),
    alert: readComp("ui", "alert.tsx"),
    badge: readComp("ui", "badge.tsx"),
    label: readComp("ui", "label.tsx"),
    input: readComp("ui", "input.tsx"),
    textarea: readComp("ui", "textarea.tsx"),
    select: readComp("ui", "select.tsx"),
    collapsible: readComp("ui", "collapsible.tsx"),
    popover: readComp("ui", "popover.tsx"),
    command: readComp("ui", "command.tsx"),
    toggle: readComp("ui", "toggle.tsx"),
    toggleGroup: readComp("ui", "toggle-group.tsx"),
    tabs: readComp("ui", "tabs.tsx"),
    contextMenu: readComp("ui", "context-menu.tsx"),
    dialog: readComp("ui", "dialog.tsx"),
    alertDialog: readComp("ui", "alert-dialog.tsx"),
    empty: readComp("ui", "empty.tsx"),
    field: readComp("ui", "field.tsx"),
    item: readComp("ui", "item.tsx"),
    kbd: readComp("ui", "kbd.tsx"),
    scrollArea: readComp("ui", "scroll-area.tsx"),
    tooltip: readComp("ui", "tooltip.tsx"),
    spinner: readComp("ui", "spinner.tsx"),
    sonner: readComp("ui", "sonner.tsx"),
    index: readComp("ui", "index.ts"),
  };

  it("aligns Button to official v4 variants, sizes and state attributes", () => {
    for (const variant of [
      "default",
      "destructive",
      "outline",
      "secondary",
      "ghost",
      "link",
    ]) {
      expect(files.button).toContain(`${variant}:`);
    }
    for (const size of [
      "default",
      "xs",
      "sm",
      "lg",
      "icon",
      "icon-xs",
      "icon-sm",
      "icon-lg",
    ]) {
      expect(files.button).toMatch(new RegExp(`["']?${size}["']?\\s*:`));
    }
    expect(files.button).not.toMatch(/\b(?:path|trigger|row):/);
    expect(files.button).toContain("Slot.Root");
    expect(files.button).toContain('data-variant={variant}');
    expect(files.button).toContain('data-size={size}');
    expect(files.button).toContain("aria-invalid");
    expect(files.button).toContain("focus-visible:ring-2");
  });

  it("aligns Alert, Badge, Label and text controls to official semantics", () => {
    expect(files.alert).toContain('role = "alert"');
    for (const variant of ["default", "destructive", "notice"]) {
      expect(files.alert).toContain(`${variant}:`);
    }
    expect(files.alert).not.toContain("asChild");
    expect(files.alert).not.toMatch(/\bstatus:|\bsize:/);
    expect(files.alert).toContain("AlertTitle");
    expect(files.alert).toContain("AlertDescription");

    expect(files.badge).toContain("Slot.Root");
    expect(files.badge).toContain("asChild");
    expect(files.badge).toContain('data-slot="badge-dot"');
    expect(themeCss).not.toContain(".badge-dot");
    for (const variant of [
      "default",
      "secondary",
      "destructive",
      "outline",
      "ghost",
      "link",
    ]) {
      expect(files.badge).toContain(`${variant}:`);
    }
    expect(files.label).toContain('from "radix-ui"');
    expect(files.label).not.toMatch(/\bmuted:/);

    expect(files.input).toContain('data-slot="input"');
    expect(files.input).toContain("aria-invalid");
    expect(files.input).toContain("focus-visible:ring-2");
    expect(files.input).not.toMatch(/\bsize:\s*\{/);
    expect(files.input).not.toContain("find:");
    expect(files.input).not.toContain("picker:");
    expect(files.textarea).toContain('data-slot="textarea"');
    expect(files.textarea).not.toMatch(/\bsize:\s*\{/);
    expect(files.textarea).not.toContain("chat:");
    expect(themeCss).not.toContain("textarea-chat");
  });

  it("aligns Select/Collapsible/Popover/Command/Toggle/Tabs to official primitives", () => {
    expect(files.select).toContain('from "radix-ui"');
    expect(files.select).toContain('data-slot="select-trigger"');
    expect(files.select).toContain('data-slot="select-content"');
    expect(files.select).toContain('data-slot="select-value"');
    expect(files.select).toContain("SelectScrollUpButton");
    expect(files.select).toContain("data-size={size}");
    expect(files.select).not.toContain("field-select");
    expect(files.select).not.toContain("picker:");

    expect(files.collapsible).toContain('from "radix-ui"');
    expect(files.collapsible).toContain('data-slot="collapsible-trigger"');
    expect(files.collapsible).toContain('data-slot="collapsible-chevron"');
    expect(files.collapsible).toContain("ChevronDownIcon");

    expect(files.popover).toContain('from "radix-ui"');
    expect(files.popover).toContain('data-slot="popover-content"');
    expect(files.popover).toContain("popover-width");
    expect(files.command).toContain('data-slot="command-input"');
    expect(files.command).toContain('data-slot="command-item"');
    expect(files.command).toContain("data-[selected=true]:bg-primary-soft");
    expect(themeCss).not.toContain("@utility command-search");

    expect(files.toggle).toContain('from "radix-ui"');
    expect(files.toggle).toContain('data-slot="toggle"');
    expect(files.toggleGroup).toContain('from "radix-ui"');
    expect(files.toggleGroup).toContain('data-slot="toggle-group"');
    expect(files.toggleGroup).toContain('data-layout={layout}');
    expect(themeCss).not.toContain("toggle-segment-size");

    expect(files.tabs).toContain('from "radix-ui"');
    expect(files.tabs).toContain('data-slot="tabs"');
    expect(files.tabs).toContain("bookmark");
    expect(files.tabs).toContain("sticky top-0");
    expect(files.tabs).toContain("flex-col");
    expect(themeCss).not.toContain("@utility reading-tablist");

    expect(files.contextMenu).toContain('from "radix-ui"');
    expect(files.contextMenu).toContain('data-slot="context-menu-content"');
    expect(files.dialog).toContain('from "radix-ui"');
    expect(files.dialog).toContain("showCloseButton");
    expect(files.alertDialog).toContain('from "radix-ui"');
  });

  it("adds and exports the official-shape Empty/Field/Item/ScrollArea/Tooltip/Kbd/Spinner components", () => {
    for (const slot of [
      "empty",
      "empty-header",
      "empty-icon",
      "empty-title",
      "empty-description",
      "empty-content",
    ]) {
      expect(files.empty).toContain(`data-slot="${slot}"`);
    }
    expect(files.field).toContain('role="alert"');
    expect(files.field).toContain('data-slot="field-error"');
    expect(files.field).toContain('data-slot="field-description"');
    expect(files.item).toContain('role="list"');
    expect(files.item).toContain("Slot.Root");
    expect(files.item).toContain('data-slot="item-actions"');
    expect(files.scrollArea).toContain('from "radix-ui"');
    expect(files.scrollArea).toContain("viewportRef");
    expect(files.scrollArea).toContain('data-slot="scroll-area-viewport"');
    expect(files.tooltip).toContain('from "radix-ui"');
    expect(files.tooltip).toContain("TooltipProvider");
    expect(files.tooltip).toContain('data-slot="tooltip-content"');
    expect(files.tooltip).toContain('data-slot="tooltip-arrow"');
    expect(files.tooltip).toContain("fill-surface-raised");
    expect(files.tooltip).toContain("stroke-line-strong");
    expect(files.tooltip).not.toContain("rotate-45");
    expect(files.kbd).toContain('data-slot="kbd"');
    expect(files.kbd).toContain('data-slot="kbd-group"');
    expect(files.spinner).toContain('role="status"');
    expect(files.spinner).toContain("animate-spin");
    expect(files.sonner).toContain("theme=\"system\"");
    expect(files.sonner).not.toContain("next-themes");
    for (const name of [
      "empty",
      "field",
      "item",
      "kbd",
      "scroll-area",
      "spinner",
      "tooltip",
    ]) {
      expect(files.index).toContain(`./${name}`);
    }
  });
});

describe("layered style entry", () => {
  it("declares theme, base, legacy, utilities order without preflight", () => {
    expect(indexCss).toMatch(/@layer\s+theme,\s*base,\s*legacy,\s*utilities;/);
    expect(indexCss).toContain('"tailwindcss/theme.css"');
    expect(indexCss).toContain('"tailwindcss/utilities.css"');
    expect(indexCss).toContain('"tw-animate-css"');
    expect(indexCss).toContain('"shadcn/tailwind.css"');
    expect(indexCss).not.toContain("preflight");
    expect(indexCss).not.toMatch(/@import\s+["']tailwindcss["']/);
    expect(indexCss).toMatch(/@import\s+["']\.\/app\.css["']\s+layer\(legacy\);/);
    expect(indexCss).toContain('"./ui-theme.css"');
    expect(mainTsx).toContain('import "./styles/index.css";');
    expect(mainTsx).not.toContain('import "./styles/app.css";');
  });

  it("keeps app.css in the legacy layer without @theme", () => {
    expect(appCss).not.toContain("@theme");
    expect(themeCss).toContain("@theme inline");
  });

  it("tokens-only app.css base and document content", () => {
    expect(appCss).toContain("--reading-width-comfortable: 820px");
    expect(appCss).toContain("--tree-row-height: 28px");
  });

  it("keeps workspace tree JS constants and CSS tokens in sync", () => {
    const layout = readFileSync(join(ROOT, "src", "lib", "layout.ts"), "utf8");
    const value = (name: string) => {
      const match = new RegExp(
        `--${name}\\s*:\\s*(\\d+)px;`,
      ).exec(appCss);
      if (!match) throw new Error(`Missing token --${name}`);
      return Number(match[1]);
    };
    expect(layout).toMatch(/TREE_ROW_HEIGHT\s*=\s*(\d+)/);
    expect(Number(/TREE_ROW_HEIGHT\s*=\s*(\d+)/.exec(layout)?.[1])).toBe(
      value("tree-row-height"),
    );
    expect(Number(/TREE_INDENT_BASE\s*=\s*(\d+)/.exec(layout)?.[1])).toBe(
      value("tree-indent-base"),
    );
    expect(Number(/TREE_INDENT_STEP\s*=\s*(\d+)/.exec(layout)?.[1])).toBe(
      value("tree-indent-step"),
    );
  });
});

describe("business shell contracts", () => {
  const appTsx = readFileSync(join(ROOT, "src", "App.tsx"), "utf8");

  it("uses Kbd instead of bare kbd for the find shortcut", () => {
    expect(appTsx).toContain("<Kbd>Ctrl+F</Kbd>");
    expect(appTsx).not.toMatch(/<kbd\b/);
  });

  it("wraps the app root with a single TooltipProvider", () => {
    expect(appTsx).toContain("<TooltipProvider>");
    expect(appTsx.match(/<TooltipProvider>/g)).toHaveLength(1);
  });
});
