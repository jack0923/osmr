import { describe, expect, it } from "vitest";
import {
  MAX_STATIC_HIGHLIGHTS,
  collectTextNodeMatches,
  findMatches,
  nextMatchIndex,
  previousMatchIndex,
} from "../src/lib/find";

describe("findMatches", () => {
  it("matches case-insensitively with original indices", () => {
    const result = findMatches("Alpha alpha ALPHA", "alpha");
    expect(result.matchCount).toBe(3);
    expect(result.matches).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
      { start: 12, end: 17 },
    ]);
    expect(result.highlightedCount).toBe(3);
  });

  it("treats whitespace-only queries as empty and finds nothing", () => {
    expect(findMatches("text", "   ").matchCount).toBe(0);
    expect(findMatches("text", "").matchCount).toBe(0);
    expect(findMatches("", "text").matchCount).toBe(0);
  });

  it("returns zero matches for absent queries", () => {
    expect(findMatches("hello world", "absent").matchCount).toBe(0);
  });

  it("escapes regular-expression metacharacters", () => {
    const result = findMatches("a.b a.b axb", "a.b");
    expect(result.matchCount).toBe(2);
  });

  it("reports the full count but caps static highlights at 5,000", () => {
    const text = "x ".repeat(6000);
    const result = findMatches(text, "x");
    expect(result.matchCount).toBe(6000);
    expect(result.highlightedCount).toBe(MAX_STATIC_HIGHLIGHTS);
    expect(result.matches.length).toBe(6000);
  });

  it("finds CJK text", () => {
    const result = findMatches("本地 Markdown 阅读，本地优先", "本地");
    expect(result.matchCount).toBe(2);
  });
});

describe("navigation", () => {
  it("cycles forward and backward across all matches", () => {
    expect(nextMatchIndex(-1, 3)).toBe(0);
    expect(nextMatchIndex(0, 3)).toBe(1);
    expect(nextMatchIndex(2, 3)).toBe(0);
    expect(previousMatchIndex(-1, 3)).toBe(2);
    expect(previousMatchIndex(0, 3)).toBe(2);
    expect(nextMatchIndex(0, 0)).toBe(-1);
    expect(previousMatchIndex(0, 0)).toBe(-1);
  });
});

describe("collectTextNodeMatches", () => {
  it("collects matches per text node in document order", () => {
    const container = document.createElement("div");
    container.innerHTML = "<p>hello <strong>world</strong> hello</p>";
    const matches = collectTextNodeMatches(container, "o");
    expect(matches.map((match) => match.index)).toEqual([0, 1, 2]);
    expect(matches.map((match) => match.node.data)).toEqual([
      "hello ",
      "world",
      " hello",
    ]);
  });

  it("returns nothing for an empty query", () => {
    const container = document.createElement("div");
    container.textContent = "abc";
    expect(collectTextNodeMatches(container, "  ")).toEqual([]);
  });
});
