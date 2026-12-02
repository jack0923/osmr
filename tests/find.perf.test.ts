import { describe, expect, it } from "vitest";
import { MAX_STATIC_HIGHLIGHTS, findMatches } from "../src/lib/find";

describe("find performance (SC-004)", () => {
  it("finds the first match in a ~1MB document within 200ms", () => {
    const text = "lorem ipsum dolor sit amet, consectetur adipiscing elit\n".repeat(
      20000,
    );
    expect(text.length).toBeGreaterThan(1024 * 1024);

    const started = performance.now();
    const result = findMatches(text, "amet");
    const elapsed = performance.now() - started;

    expect(result.matchCount).toBe(20000);
    expect(result.highlightedCount).toBe(MAX_STATIC_HIGHLIGHTS);
    expect(elapsed).toBeLessThan(200);
  });

  it("keeps the full count while capping static highlights at 5,000", () => {
    const text = "needle\n".repeat(8000);
    const result = findMatches(text, "needle");
    expect(result.matchCount).toBe(8000);
    expect(result.highlightedCount).toBe(5000);
    expect(result.matches).toHaveLength(8000);
  });
});
