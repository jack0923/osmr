import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const themeCss = readFileSync(
  join(ROOT, "src", "styles", "ui-theme.css"),
  "utf8",
);
const mainTsx = readFileSync(join(ROOT, "src", "main.tsx"), "utf8");

function collectTsx(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectTsx(path);
    return extname(path) === ".tsx" ? [path] : [];
  });
}

describe("ui-icons token baseline", () => {
  it("drives lucide stroke width from the provider at whole pixels", () => {
    // absoluteStrokeWidth with size=16 emits stroke-width=3 on a 24 viewBox,
    // i.e. 2 physical px at the common 16px icon size. A CSS rule would beat
    // the presentation attribute, so none may set stroke-width on lucide icons.
    expect(mainTsx).toMatch(/<LucideProvider[^>]*absoluteStrokeWidth/);
    expect(mainTsx).toMatch(/<LucideProvider[^>]*size=\{16\}/);
    expect(themeCss).not.toMatch(/svg\.lucide\s*\{[^}]*stroke-width/);
    expect(themeCss).not.toMatch(/--icon-stroke/);
  });

  it("has no per-icon strokeWidth or numeric size props in source", () => {
    const violations: string[] = [];
    for (const path of collectTsx(join(ROOT, "src"))) {
      const source = readFileSync(path, "utf8");
      // The only allowed numeric size is the global LucideProvider in main.tsx;
      // individual icons are sized with CSS classes so strokes stay whole px.
      const stripped = path.endsWith("main.tsx")
        ? source.replace(/<LucideProvider[^>]*size=\{16\}[^>]*>/g, "")
        : source;
      const stroke = stripped.match(/\bstrokeWidth\s*=/g);
      const numericSize = stripped.match(/\bsize\s*=\s*\{\s*\d+\s*\}/g);
      if (stroke || numericSize) {
        violations.push(`${path}: ${[...(stroke ?? []), ...(numericSize ?? [])].join(", ")}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("keeps lucide icons decorative when placed next to text or inside labelled controls", () => {
    const emptyState = readFileSync(
      join(ROOT, "src", "components", "EmptyState.tsx"),
      "utf8",
    );
    expect(emptyState).toContain("<Spinner aria-hidden=\"true\" />");
    const documentView = readFileSync(
      join(ROOT, "src", "components", "DocumentView.tsx"),
      "utf8",
    );
    expect(documentView).toContain("aria-label={`复制路径：${doc.relativePath}`}");
  });
});
