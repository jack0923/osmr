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
  /(?:from\s+|import\s*)["'](?:@radix-ui\/[^"']+|sonner(?:\/[^"']*)?)["']/g;
const RAW_CONTROL_TAGS = [
  "button",
  "select",
  "details",
  "summary",
  "input",
  "textarea",
] as const;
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
]);
const LEGACY_CONTROL_SELECTOR = new RegExp(
  String.raw`\.(?:${[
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
  ].join("|")})(?![-a-zA-Z0-9_])|\.picker-field\s+(?:input|select)\b|(?:^|\n)\s*summary\s*\{|\.(?:scan-warnings|settings-licenses)\s+summary\b`,
  "gm",
);
const CLASS_ATTRIBUTE =
  /className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([\s\S]*?)\})/g;
const FORBIDDEN_ROLES = ["tablist", "tab", "option", "listbox"] as const;

interface Violation {
  file: string;
  message: string;
  matches: string[];
}

function stripTokenDefinitions(source: string): string {
  let result = source;
  const opener = /:root\s*\{/;
  let match = opener.exec(result);
  while (match) {
    const open = result.indexOf("{", match.index);
    let depth = 0;
    let end = -1;
    for (let index = open; index < result.length; index += 1) {
      if (result[index] === "{") depth += 1;
      if (result[index] === "}") {
        depth -= 1;
        if (depth === 0) {
          end = index;
          break;
        }
      }
    }
    if (end < 0) break;
    result = result.slice(0, match.index) + result.slice(end + 1);
    match = opener.exec(result);
  }
  return result;
}

function matchAll(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].map((match) => match[0]);
}

/** 纯文本扫描：供当前源码与违规样例共用，保证规则本身有效。 */
export function scanSource(file: string, rawSource: string): Violation[] {
  const violations: Violation[] = [];
  const normalized = file.replace(/\\/g, "/");
  const extension = extname(normalized);
  const isUiLayer = normalized.startsWith("src/components/ui/");
  const scanned =
    extension === ".css" ? stripTokenDefinitions(rawSource) : rawSource;

  const rawColors = matchAll(scanned, RAW_COLOR);
  // CSS 的原始色值只允许存在于 :root token 定义区；TS/TSX 一律禁止。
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

      const legacyClasses: string[] = [];
      for (const match of rawSource.matchAll(CLASS_ATTRIBUTE)) {
        const expression = match[1] ?? match[2] ?? match[3] ?? "";
        for (const token of expression.matchAll(/[A-Za-z0-9_-]+/g)) {
          if (LEGACY_CONTROL_CLASSES.has(token[0])) {
            legacyClasses.push(token[0]);
          }
        }
      }
      if (legacyClasses.length > 0) {
        violations.push({
          file: normalized,
          message: "legacy control class outside src/components/ui",
          matches: legacyClasses,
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
  }

  if (normalized === "src/styles/app.css") {
    const legacySelectors = matchAll(rawSource, LEGACY_CONTROL_SELECTOR);
    if (legacySelectors.length > 0) {
      violations.push({
        file: normalized,
        message: "legacy control selector in app.css",
        matches: legacySelectors,
      });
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
        "src/components/Example.tsx",
        'import * as Dialog from "@radix-ui/react-dialog";',
      ),
    ).toContain("direct third-party UI primitive import outside src/components/ui");
    expect(
      violations("src/components/Example.tsx", 'import { toast } from "sonner";'),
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
        '<div className="settings-error" role="alert" />',
      ),
    ).toContain("legacy control class outside src/components/ui");
    expect(
      violations(
        "src/components/Example.tsx",
        '<div className="font-picker-popover" role="listbox" />',
      ),
    ).toEqual(
      expect.arrayContaining([
        "legacy control class outside src/components/ui",
        "hand-written role=listbox outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/components/Example.tsx",
        '<div role="tablist"><button role="tab">a</button><div role="option" /></div>',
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
        '<div className="reading-bookmarks" /><span className="mode-badge" /><span className="dirty-badge" /><span className="saved-badge" /><span className="font-badge" /><div className="scan-status" />',
      ),
    ).toEqual(
      expect.arrayContaining([
        "legacy control class outside src/components/ui",
      ]),
    );
    expect(
      violations(
        "src/styles/app.css",
        ".button { color: var(--role-text); }",
      ),
    ).toContain("legacy control selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".picker-field input { color: var(--role-text); }",
      ),
    ).toContain("legacy control selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".picker-field select { color: var(--role-text); }",
      ),
    ).toContain("legacy control selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".scan-warnings summary { cursor: pointer; }",
      ),
    ).toContain("legacy control selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        "summary { cursor: pointer; }",
      ),
    ).toContain("legacy control selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".font-picker-popover { position: absolute; }",
      ),
    ).toContain("legacy control selector in app.css");
    expect(
      violations(
        "src/styles/app.css",
        ".reading-bookmarks { display: flex; }\n.mode-badge { color: var(--role-text); }\n.dirty-badge { color: var(--role-text); }\n.saved-badge { color: var(--role-text); }\n.font-badge { color: var(--role-text); }\n.scan-status { color: var(--role-text); }",
      ),
    ).toContain("legacy control selector in app.css");
  });

  it("allows semantic classes, data variants and component-layer primitives", () => {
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
        '<Button variant="primary" className="sidebar-folder-button">保存</Button>',
      ),
    ).toEqual([]);
    expect(
      scanSource(
        "src/styles/app.css",
        ":root { --ink: #1b1d1f; }\n.example { color: var(--role-text); }",
      ),
    ).toEqual([]);
  });
});
