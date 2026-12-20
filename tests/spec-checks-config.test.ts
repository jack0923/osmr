import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AMBIGUITY_TERMS,
  CHECKS,
  formatCheckMessage,
  SEVERITIES,
  SEVERITY_LABELS,
  UNBOUNDED_QUANTIFIERS,
  type CheckId,
} from "../src/lib/specChecksConfig";

const CHECK_IDS: CheckId[] = [
  "SL001",
  "SL002",
  "SL003",
  "SL004",
  "SL005",
  "SL010",
  "SL011",
  "SL012",
  "SL013",
  "SL020",
  "SL021",
  "SL022",
  "SL023",
];

describe("spec checks config registry", () => {
  it("defines every rule id with the expected severity and metadata", () => {
    expect(Object.keys(CHECKS).sort()).toEqual([...CHECK_IDS].sort());
    const expectedSeverity: Record<CheckId, (typeof SEVERITIES)[number]> = {
      SL001: "error",
      SL002: "error",
      SL003: "error",
      SL004: "error",
      SL005: "error",
      SL010: "warning",
      SL011: "warning",
      SL012: "warning",
      SL013: "warning",
      SL020: "warning",
      SL021: "warning",
      SL022: "warning",
      SL023: "info",
    };
    for (const id of CHECK_IDS) {
      const definition = CHECKS[id];
      expect(definition.severity, id).toBe(expectedSeverity[id]);
      expect(definition.title.trim().length, id).toBeGreaterThan(0);
      expect(Object.keys(definition.messages).length, id).toBeGreaterThan(0);
    }
  });

  it("exposes severity labels and word lists", () => {
    expect(SEVERITIES).toEqual(["error", "warning", "info"]);
    expect(SEVERITY_LABELS).toEqual({
      error: "错误",
      warning: "警告",
      info: "提示",
    });
    expect([...AMBIGUITY_TERMS]).toEqual([
      "fast",
      "quickly",
      "appropriate",
      "reasonable",
      "etc.",
      "as needed",
    ]);
    expect([...UNBOUNDED_QUANTIFIERS]).toEqual(["some", "several", "many"]);
  });

  it("formats message placeholders and keeps unknown placeholders", () => {
    expect(
      formatCheckMessage("SL010", "default", {
        requirement: "Search",
        others: "search, api",
      }),
    ).toBe('Requirement "Search" 与 search, api 中的 Requirement 近重复。');
    expect(
      formatCheckMessage("SL013", "archivedIncomplete", {
        done: "1",
        total: "3",
      }),
    ).toBe("变更已归档，但仍有未完成任务（1/3）。");
    expect(formatCheckMessage("SL001", "missing", {})).toBe("missing");
    expect(formatCheckMessage("SL003", "default", {})).toContain("{capability}");
  });

  it("keeps config and engine modules free of Tauri, API and React imports", () => {
    for (const file of ["specChecksConfig.ts", "specChecks.ts"]) {
      const source = readFileSync(join(process.cwd(), "src", "lib", file), "utf8");
      expect(source, file).not.toMatch(/@tauri-apps/);
      expect(source, file).not.toMatch(/from\s+["'][^"']*api\//);
      expect(source, file).not.toMatch(/from\s+["']react["']/);
    }
  });
});
