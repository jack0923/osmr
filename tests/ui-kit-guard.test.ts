import { readFileSync, readdirSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|fill|stroke|outline|divide|from|via|to|shadow|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b/g;
const ARBITRARY_COLOR =
  /\b(?:bg|text|border|ring|fill|stroke|outline|divide|from|via|to|shadow|accent|caret|decoration)-\[[^\]]+\]/g;
const ARBITRARY_RADIUS = /\brounded(?:-[a-z]+)?-\[[^\]]+\]/g;
const ARBITRARY_SPACING =
  /\b(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|min-h|max-w|max-h|top|right|bottom|left|inset|inset-x|inset-y|translate-x|translate-y|scroll-m|scroll-p)-\[[^\]]+\]/g;
const THIRD_PARTY_UI_IMPORT =
  /(?:from\s+|import\s*)["'](?:radix-ui(?:\/[^"']+)?|@radix-ui\/[^"']+|sonner(?:\/[^"']*)?|tw-animate-css(?:\/[^"']*)?|cmdk(?:\/[^"']*)?)["']/g;
const RAW_CONTROL_TAGS = [
  "button",
  "select",
  "details",
  "summary",
  "input",
  "textarea",
] as const;
const FORBIDDEN_ROLES = ["tablist", "tab", "option", "listbox"] as const;

const LEGACY_CONTROL_CLASSES = new Set([
  "button",
  "icon-button",
  "link-button",
  "error-banner",
  "notice-banner",
  "settings-error",
  "settings-notice",
  "settings-status",
  "picker-error",
  "picker-notice",
  "picker-confirm",
  "picker-row-error",
  "picker-status",
  "yaml-error",
  "ai-chat-notice",
  "find-input",
  "ai-chat-input",
  "settings-ai-confirm",
  "settings-ai-hint",
  "settings-ai-label",
  "reading-width-option",
  "translation-option",
  "reading-bookmark",
  "reading-bookmarks",
  "document-path",
  "mode-badge",
  "dirty-badge",
  "saved-badge",
  "font-badge",
  "scan-status",
  "font-picker-trigger",
  "font-picker-search",
  "font-picker-popover",
  "font-picker-list",
  "font-picker-option",
  "font-picker-empty",
  "picker-recent-row",
  "picker-connection-select",
  "spinner",
  "content",
]);
const LEGACY_CONTROL_PREFIXES = [
  "empty-",
  "settings-",
  "font-picker-",
  "picker-",
  "ai-chat-",
  "find-",
  "tree-",
  "brand-",
  "sidebar-",
  "reading-bookmark",
  "document-header",
  "document-heading",
  "document-title",
  "document-actions",
  "document-view-options",
  "app-shell",
  "app-header",
  "app-body",
  "header-actions",
  "scan-warnings",
  "preview-warning",
];
const PRIVATE_UTILITIES = new Set([
  "dialog-width-default",
  "dialog-width-settings",
  "dialog-width-picker",
  "dialog-surface",
  "dialog-padding",
  "dialog-stable",
  "select-content-width",
  "popover-width",
  "dialog-pinned",
  "dialog-hint",
  "dialog-error",
  "dialog-footer",
  "dialog-description",
  "dialog-body",
  "tabs-grid",
  "tabs-badge",
  "tabs-badge-size",
  "field-narrow",
  "field-wide",
  "reading-tablist",
  "bookmark-size",
  "toggle-segment-size",
  "toggle-size-sm",
  "toggle-size-lg",
  "badge-dot",
  "badge-size-default",
  "badge-size-sm",
  "badge-size-xs",
  "control-kbd",
  "control-height",
  "control-padding",
  "control-transition",
  "icon-button-size",
  "icon-button-radius",
  "type-control",
  "type-form",
  "type-label",
  "type-alert",
  "type-banner",
  "type-path",
  "type-trigger",
  "type-icon",
  "alert-block",
  "alert-banner",
  "alert-inline",
  "alert-plain",
  "alert-code",
  "alert-scan",
  "field-control",
  "field-select",
  "menu-min-width",
  "menu-padding",
  "menu-item-radius",
  "toast-width",
  "toast-padding",
  "toast-danger-border",
  "textarea-min-height",
  "textarea-chat",
  "trigger-padding",
  "row-button-focus",
  "collapse-chevron",
  "command-search",
  "command-list",
  "command-item",
  "command-empty",
  "input-search-box",
  "reading-tablist",
]);

const ALLOWED_APP_CSS_CLASSES = new Set([
  "markdown-body",
  "document-view",
  "document-sheet",
  "yaml-view-body",
  "yaml-source",
  "yaml-line",
  "yaml-text",
  "yaml-key",
  "yaml-value",
  "yaml-comment",
  "editor-layout",
  "editor-pane",
  "preview-pane",
  "pane-label",
  "editor-host",
  "editor-context-anchor",
  "preview-body",
  "find-highlight",
  "find-highlight-active",
  "footnote-definition",
  "image-error",
]);
const ALLOWED_APP_CSS_PREFIXES = ["yaml-", "cm-"];

const CLASS_ATTRIBUTE =
  /className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([\s\S]*?)\})/g;

interface Violation {
  file: string;
  message: string;
  matches: string[];
}

function findBlockEnd(source: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function stripBlocks(source: string, opener: RegExp): string {
  let result = source;
  const pattern = new RegExp(opener.source, opener.flags.includes("g") ? opener.flags : `${opener.flags}g`);
  let match = pattern.exec(result);
  while (match) {
    const open = result.indexOf("{", match.index);
    if (open < 0) break;
    const end = findBlockEnd(result, open);
    if (end < 0) break;
    result = result.slice(0, match.index) + result.slice(end + 1);
    pattern.lastIndex = 0;
    match = pattern.exec(result);
  }
  return result;
}

/** 去掉 token 定义区（:root 与 @theme）以及注释，只留规则区用于分域扫描。 */
function stripTokenDefinitions(source: string): string {
  let result = source.replace(/\/\*[\s\S]*?\*\//g, "");
  result = result.replace(/url\([^)]*\)/g, "url()");
  result = result.replace(/@media[^{]+\{/g, "{");
  result = stripBlocks(result, /:root\s*\{/g);
  result = stripBlocks(result, /:root\[data-theme[^\]]*\]\s*\{/g);
  result = stripBlocks(result, /@theme(?:\s+inline)?\s*\{/g);
  return result;
}

function matchAll(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].map((match) => match[0]);
}

function classTokens(source: string): string[] {
  const tokens: string[] = [];
  for (const match of source.matchAll(CLASS_ATTRIBUTE)) {
    const expression = match[1] ?? match[2] ?? match[3] ?? "";
    for (const token of expression.matchAll(/[A-Za-z0-9_:-]+/g)) {
      tokens.push(token[0]);
    }
  }
  return tokens;
}

function isBannedBusinessClass(token: string): string | null {
  if (LEGACY_CONTROL_CLASSES.has(token)) return "legacy control class";
  if (LEGACY_CONTROL_PREFIXES.some((prefix) => token.startsWith(prefix))) {
    return "business visual helper class";
  }
  if (PRIVATE_UTILITIES.has(token)) return "private component utility";
  return null;
}

/** 纯文本扫描：供当前源码与违规样例共用，保证规则本身有效。 */
export function scanSource(file: string, rawSource: string): Violation[] {
  const violations: Violation[] = [];
  const normalized = file.replace(/\\/g, "/");
  const extension = extname(normalized);
  const isUiLayer = normalized.startsWith("src/components/ui/");
  const isStylesheet = extension === ".css";
  const scannedCss = isStylesheet ? stripTokenDefinitions(rawSource) : rawSource;

  const rawColors = matchAll(isStylesheet ? scannedCss : rawSource, RAW_COLOR);
  if (rawColors.length > 0) {
    violations.push({
      file: normalized,
      message: "raw color value outside token definitions",
      matches: rawColors,
    });
  }

  const palette = matchAll(rawSource, PALETTE_CLASS);
  if (palette.length > 0) {
    violations.push({
      file: normalized,
      message: "Tailwind palette class",
      matches: palette,
    });
  }

  const arbitraryValues = [
    ...matchAll(rawSource, ARBITRARY_COLOR),
    ...matchAll(rawSource, ARBITRARY_RADIUS),
    ...matchAll(rawSource, ARBITRARY_SPACING),
  ];
  if (arbitraryValues.length > 0) {
    violations.push({
      file: normalized,
      message: "arbitrary color/radius/spacing value",
      matches: arbitraryValues,
    });
  }

  if (isStylesheet) {
    const literalPatterns: Array<[RegExp, string]> = [
      [
        /\b(?:border-radius|box-shadow|font-size)\s*:\s*(?!\s*var\()[^;]*\d[^;]*;/g,
        "raw radius/shadow/font-size literal outside token definitions",
      ],
      [
        /\b(?:transition|animation)(?:-[a-z]+)?\s*:\s*(?!\s*var\()[^;]*\d+(?:ms|s)\b[^;]*;/g,
        "raw motion duration literal outside token definitions",
      ],
      [
        /\b(?:width|height|min-width|max-width|min-height|max-height|padding|margin|gap|top|right|bottom|left|border-width|outline-width|outline-offset)\s*:\s*(?!\s*var\()[^;]*\d+(?:px|rem)\b[^;]*;/g,
        "raw size literal outside token definitions",
      ],
    ];
    for (const [pattern, message] of literalPatterns) {
      const matches = matchAll(scannedCss, pattern);
      if (matches.length > 0) {
        violations.push({ file: normalized, message, matches });
      }
    }
  }

  if (normalized === "src/styles/app.css") {
    const classes = new Set(
      [...scannedCss.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((match) => match[1]),
    );
    const forbidden = [...classes].filter(
      (token) =>
        !ALLOWED_APP_CSS_CLASSES.has(token) &&
        !ALLOWED_APP_CSS_PREFIXES.some((prefix) => token.startsWith(prefix)),
    );
    if (forbidden.length > 0) {
      violations.push({
        file: normalized,
        message: "business visual selector in app.css",
        matches: forbidden.map((token) => `.${token}`),
      });
    }
  }

  if (extension === ".ts" || extension === ".tsx") {
    if (!isUiLayer) {
      const directImports = matchAll(rawSource, THIRD_PARTY_UI_IMPORT);
      if (directImports.length > 0) {
        violations.push({
          file: normalized,
          message: "direct third-party UI primitive import outside src/components/ui",
          matches: directImports,
        });
      }

      for (const tag of RAW_CONTROL_TAGS) {
        const rawTags = matchAll(rawSource, new RegExp(`<${tag}\\b`, "g"));
        if (rawTags.length > 0) {
          violations.push({
            file: normalized,
            message: `raw <${tag}> outside src/components/ui`,
            matches: rawTags,
          });
        }
      }

      const bareKbd = matchAll(rawSource, /<kbd\b/g);
      if (bareKbd.length > 0) {
        violations.push({
          file: normalized,
          message: "bare <kbd> outside src/components/ui",
          matches: bareKbd,
        });
      }

      const legacyClasses: string[] = [];
      const privateUtilities: string[] = [];
      for (const token of classTokens(rawSource)) {
        const kind = isBannedBusinessClass(token);
        if (kind === "private component utility") privateUtilities.push(token);
        else if (kind) legacyClasses.push(token);
      }
      if (legacyClasses.length > 0) {
        violations.push({
          file: normalized,
          message: "legacy control class outside src/components/ui",
          matches: [...new Set(legacyClasses)],
        });
      }
      if (privateUtilities.length > 0) {
        violations.push({
          file: normalized,
          message: "private component utility outside src/components/ui",
          matches: [...new Set(privateUtilities)],
        });
      }

      const interactiveTitle = [
        ...rawSource.matchAll(
          /<(?:Button|button|a|input|textarea|select)\b[^<>]*?\btitle\s*=[^<>]*?>/g,
        ),
      ].map((match) => match[0]);
      if (interactiveTitle.length > 0) {
        violations.push({
          file: normalized,
          message: "interactive control uses native title instead of Tooltip",
          matches: interactiveTitle,
        });
      }

      for (const role of FORBIDDEN_ROLES) {
        const rolePattern = new RegExp(
          `(?<!\\[)role\\s*=\\s*(?:"${role}"|'${role}'|\`${role}\`)`,
          "g",
        );
        const handwrittenRoles = matchAll(rawSource, rolePattern);
        if (handwrittenRoles.length > 0) {
          violations.push({
            file: normalized,
            message: `hand-written role=${role} outside src/components/ui`,
            matches: handwrittenRoles,
          });
        }
      }
    }

    if (extension === ".tsx") {
      const hardcodedIconStroke = matchAll(rawSource, /\bstrokeWidth\s*=/g);
      if (hardcodedIconStroke.length > 0) {
        violations.push({
          file: normalized,
          message: "per-icon hardcoded strokeWidth",
          matches: hardcodedIconStroke,
        });
      }
      // A global LucideProvider may set a numeric size for all icons; only
      // per-icon numeric sizes are banned (icons use CSS classes for sizing).
      const iconScanSource = rawSource.replace(
        /<LucideProvider\b[^>]*\bsize\s*=\s*\{\s*\d+\s*\}[^>]*>/g,
        "",
      );
      const numericIconSize = matchAll(iconScanSource, /\bsize\s*=\s*\{\s*\d+\s*\}/g);
      if (numericIconSize.length > 0) {
        violations.push({
          file: normalized,
          message: "per-icon numeric size attribute",
          matches: numericIconSize,
        });
      }
    }
  }

  return violations;
}

function collectSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectSourceFiles(path);
    return [path];
  });
}

function scanRepository(): Violation[] {
  return collectSourceFiles(SRC)
    .filter((path) => [".css", ".ts", ".tsx"].includes(extname(path)))
    .flatMap((path) => {
      const file = relative(ROOT, path).replace(/\\/g, "/");
      return scanSource(file, readFileSync(path, "utf8"));
    });
}

describe("ui-kit static constraints", () => {
  it("keeps the current source free of hardcoded styles and bypassed UI imports", () => {
    expect(scanRepository()).toEqual([]);
  });

  it("keeps components.json free of built-in registry overrides", () => {
    const raw = readFileSync(join(ROOT, "components.json"), "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(raw).not.toContain("@shadcn");
    expect(parsed).not.toHaveProperty("registries");
  });

  it("rejects violation samples for all guarded categories", () => {
    const violations = (file: string, source: string) =>
      scanSource(file, source).map((entry) => entry.message);

    expect(violations("src/components/Example.tsx", '<div className="bg-zinc-500" />')).toContain(
      "Tailwind palette class",
    );
    expect(violations("src/components/Example.tsx", '<div className="rounded-[3px]" />')).toContain(
      "arbitrary color/radius/spacing value",
    );
    expect(violations("src/components/Example.tsx", '<div className="p-[13px]" />')).toContain(
      "arbitrary color/radius/spacing value",
    );
    expect(violations("src/components/Example.tsx", '<div className="bg-[#fff]" />')).toContain(
      "arbitrary color/radius/spacing value",
    );
    expect(violations("src/components/Example.tsx", 'const color = "#0f766e";')).toContain(
      "raw color value outside token definitions",
    );
    expect(
      violations(
        "src/styles/app.css",
        ".example { color: #fff; }",
      ),
    ).toContain("raw color value outside token definitions");
    expect(
      violations(
        "src/styles/app.css",
        ".example { border-radius: 3px; }",
      ),
    ).toContain("raw radius/shadow/font-size literal outside token definitions");
    expect(
      violations(
        "src/styles/app.css",
        ".example { font-size: 12px; }",
      ),
    ).toContain("raw radius/shadow/font-size literal outside token definitions");
    expect(
      violations(
        "src/styles/app.css",
        ".example { transition: color 120ms ease; }",
      ),
    ).toContain("raw motion duration literal outside token definitions");
    expect(
      violations(
        "src/styles/app.css",
        ".example { padding: 12px; }",
      ),
    ).toContain("raw size literal outside token definitions");
    expect(
      violations(
        "src/styles/app.css",
        ".button { color: var(--role-text); }",
      ),
    ).toContain("business visual selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".picker-field input { color: var(--role-text); }",
      ),
    ).toContain("business visual selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".scan-warnings summary { cursor: pointer; }",
      ),
    ).toContain("business visual selector in app.css");
    expect(
      violations(
        "src/components/Example.tsx",
        '<div className="settings-error dialog-pinned tabs-grid" />',
      ),
    ).toEqual(
      expect.arrayContaining([
        "legacy control class outside src/components/ui",
        "private component utility outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/components/Example.tsx",
        'import * as Dialog from "@radix-ui/react-dialog";',
      ),
    ).toContain("direct third-party UI primitive import outside src/components/ui");
    expect(
      violations("src/components/Example.tsx", 'import { toast } from "sonner";'),
    ).toContain("direct third-party UI primitive import outside src/components/ui");
    expect(
      violations("src/components/Example.tsx", 'import { Dialog } from "radix-ui";'),
    ).toContain("direct third-party UI primitive import outside src/components/ui");
    expect(
      violations("src/components/Example.tsx", 'import "tw-animate-css";'),
    ).toContain("direct third-party UI primitive import outside src/components/ui");
    expect(
      violations(
        "src/components/Example.tsx",
        '<button className="button" onClick={() => {}}>保存</button>',
      ),
    ).toEqual(
      expect.arrayContaining([
        "raw <button> outside src/components/ui",
        "legacy control class outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/components/Example.tsx",
        '<select aria-label="x"><option>a</option></select>',
      ),
    ).toContain("raw <select> outside src/components/ui");
    expect(
      violations(
        "src/components/Example.tsx",
        "<details><summary>更多</summary><p>内容</p></details>",
      ),
    ).toEqual(
      expect.arrayContaining([
        "raw <details> outside src/components/ui",
        "raw <summary> outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/components/Example.tsx",
        "<input aria-label=\"x\" /><textarea aria-label=\"y\" />",
      ),
    ).toEqual(
      expect.arrayContaining([
        "raw <input> outside src/components/ui",
        "raw <textarea> outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/components/Example.tsx",
        '<div role="tablist"><span role="tab">a</span><div role="option" /></div>',
      ),
    ).toEqual(
      expect.arrayContaining([
        "hand-written role=tablist outside src/components/ui",
        "hand-written role=tab outside src/components/ui",
        "hand-written role=option outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/components/Example.tsx",
        '<span>Ctrl+F</span><kbd>Ctrl+F</kbd>',
      ),
    ).toContain("bare <kbd> outside src/components/ui");
    expect(
      violations(
        "src/components/Example.tsx",
        '<Button title="关闭">关闭</Button>',
      ),
    ).toContain("interactive control uses native title instead of Tooltip");
    expect(
      violations(
        "src/components/Example.tsx",
        '<ArrowUp size={16} strokeWidth={1.5} />',
      ),
    ).toEqual(
      expect.arrayContaining([
        "per-icon hardcoded strokeWidth",
        "per-icon numeric size attribute",
      ]),
    );
  });

  it("allows semantic classes, data variants, static titles and component-layer primitives", () => {
    expect(
      scanSource(
        "src/components/ui/example.tsx",
        '<div data-slot="x" className="bg-surface text-text data-[state=active]:bg-primary-soft" />',
      ),
    ).toEqual([]);
    expect(
      scanSource(
        "src/components/ui/example.tsx",
        'import * as Dialog from "@radix-ui/react-dialog";',
      ),
    ).toEqual([]);
    expect(
      scanSource(
        "src/components/ui/example.tsx",
        '<button data-slot="button" className="button">inner primitive</button>',
      ),
    ).toEqual([]);
    expect(
      scanSource(
        "src/components/Example.tsx",
        '<Button variant="default" className="w-full justify-start">保存</Button>',
      ),
    ).toEqual([]);
    expect(
      scanSource(
        "src/components/Example.tsx",
        '<span title="完整路径">截断路径</span>',
      ),
    ).toEqual([]);
    expect(
      scanSource(
        "src/styles/app.css",
        ":root { --ink: #1b1d1f; --gap: 12px; }\n.markdown-body { color: var(--role-text); padding: var(--reading-padding); }",
      ),
    ).toEqual([]);
  });
});
