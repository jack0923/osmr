import { describe, expect, it } from "vitest";
import {
  buildBatches,
  collectRawTextTasks,
  collectTasks,
  groupTasksByBlock,
  isLikelyTechnicalText,
  normalizeText,
  shouldSkipText,
  uniqueTaskTexts,
} from "../src/features/translation/tasks";

function container(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

function collectedTexts(html: string): string[] {
  return collectTasks(container(html)).map((task) => task.normalizedText);
}

describe("translation text collection", () => {
  it("normalizes whitespace and nbsp", () => {
    expect(normalizeText("  a \n b\t c  ")).toBe("a b c");
    expect(normalizeText("")).toBe("");
  });

  it("collects prose in blocks and skips code-like containers", () => {
    const texts = collectedTexts(`
      <h1>Getting started</h1>
      <p>Hello <code>npm run build</code> world</p>
      <pre>const value = 1;</pre>
      <p><kbd>Ctrl</kbd> opens the panel</p>
      <div translate="no">Do not translate</div>
      <p aria-hidden="true">Hidden text</p>
      <p>This is <strong>bold</strong> prose</p>
    `);

    expect(texts).toContain("Getting started");
    expect(texts).toContain("Hello");
    expect(texts).toContain("world");
    expect(texts).toContain("opens the panel");
    expect(texts).toContain("This is");
    expect(texts).toContain("prose");
    expect(texts).not.toContain("const value = 1;");
    expect(texts).not.toContain("Do not translate");
    expect(texts).not.toContain("Hidden text");
  });

  it("skips Chinese, symbol-only, letterless and oversized text", () => {
    expect(shouldSkipText("这是一段已经中文的内容")).toBe(true);
    expect(shouldSkipText("12345 - 678")).toBe(true);
    expect(shouldSkipText("……")).toBe(true);
    expect(shouldSkipText("x".repeat(2001))).toBe(true);
    expect(shouldSkipText("Hello world")).toBe(false);
    expect(collectedTexts("<p>这是中文段落</p><p>12345</p>")).toEqual([]);
  });

  it("skips technical commands, paths, files and versions", () => {
    expect(isLikelyTechnicalText("npm run build")).toBe(true);
    expect(isLikelyTechnicalText("./scripts/run.sh")).toBe(true);
    expect(isLikelyTechnicalText("package.json")).toBe(true);
    expect(isLikelyTechnicalText("v1.2.3")).toBe(true);
    expect(isLikelyTechnicalText("README")).toBe(true);
    expect(isLikelyTechnicalText("Hello world")).toBe(false);

    const list = container("<ul><li>slug</li><li>First item</li></ul>");
    const tasks = collectTasks(list);
    expect(tasks.map((task) => task.normalizedText)).toEqual(["First item"]);
  });

  it("preserves document order and deduplicates text segments", () => {
    const root = container(`
      <p>Second sentence</p>
      <p>First sentence</p>
      <p>Second sentence</p>
    `);
    const tasks = collectTasks(root);
    expect(tasks.map((task) => task.normalizedText)).toEqual([
      "Second sentence",
      "First sentence",
      "Second sentence",
    ]);
    expect(uniqueTaskTexts(tasks)).toEqual(["Second sentence", "First sentence"]);
  });
});

describe("translation grouping and batching", () => {
  it("groups tasks by block and chunks every eight blocks", () => {
    const html = Array.from(
      { length: 10 },
      (_, index) => `<p>Paragraph number ${index}</p>`,
    ).join("");
    const tasks = collectTasks(container(html));
    expect(tasks).toHaveLength(10);

    const groups = groupTasksByBlock(tasks, 8);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveLength(8);
    expect(groups[1]).toHaveLength(2);
    expect(groups[0][0].normalizedText).toBe("Paragraph number 0");
    expect(groups[1][1].normalizedText).toBe("Paragraph number 9");
  });

  it("keeps multiple text nodes of the same block together", () => {
    const tasks = collectTasks(
      container("<p>Hello <strong>bold</strong> world</p><p>Next block</p>"),
    );
    const groups = groupTasksByBlock(tasks, 8);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((task) => task.normalizedText)).toEqual([
      "Hello",
      "bold",
      "world",
      "Next block",
    ]);
  });

  it("builds batches by item and character budgets", () => {
    expect(buildBatches(["a", "b", "c"], 2, 100)).toEqual([["a", "b"], ["c"]]);
    expect(buildBatches(["12345", "67890"], 8, 6)).toEqual([["12345"], ["67890"]]);
    expect(buildBatches(["1234567890"], 8, 6)).toEqual([["1234567890"]]);
    expect(buildBatches([], 8, 3200)).toEqual([]);
  });
});

describe("raw text collection for applying translations", () => {
  it("collects text nodes without text-level filtering but keeps DOM skips", () => {
    const root = container("<p>Hello world</p><p>这是中文</p><pre>code</pre>");
    const tasks = collectRawTextTasks(root);
    expect(tasks.map((task) => task.normalizedText)).toEqual([
      "Hello world",
      "这是中文",
    ]);
  });
});
