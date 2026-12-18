import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const themeCss = readFileSync(
  join(ROOT, "src", "styles", "ui-theme.css"),
  "utf8",
);

function collectTsx(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectTsx(path);
    return extname(path) === ".tsx" ? [path] : [];
  });
}

describe("ui-icons token baseline", () => {
  it("drives lucide stroke width from a global token", () => {
    expect(themeCss).toMatch(/--icon-stroke:\s*1\.5;/);
    expect(themeCss).toMatch(
      /svg\.lucide\s*\{[^}]*stroke-width:\s*var\(--icon-stroke\)/,
    );
  });

  it("has no per-icon strokeWidth or numeric size props in source", () => {
    const violations: string[] = [];
    for (const path of collectTsx(join(ROOT, "src"))) {
      const source = readFileSync(path, "utf8");
      const stroke = source.match(/\bstrokeWidth\s*=/g);
      const numericSize = source.match(/\bsize\s*=\s*\{\s*\d+\s*\}/g);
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
