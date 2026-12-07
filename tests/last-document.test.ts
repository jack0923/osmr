import { describe, expect, it } from "vitest";
import {
  MAX_LAST_DOCUMENTS,
  extractLastDocumentPaths,
  isSafeRelativePath,
  parseLastDocumentRecord,
  pushLastDocument,
} from "../src/features/workspace/lastDocument";

describe("isSafeRelativePath", () => {
  it("接受普通相对路径", () => {
    expect(isSafeRelativePath("a.md")).toBe(true);
    expect(isSafeRelativePath("docs/a.md")).toBe(true);
    expect(isSafeRelativePath("openspec/changes/x/proposal.md")).toBe(true);
  });

  it("拒绝空串、绝对路径、反斜杠与危险段", () => {
    expect(isSafeRelativePath("")).toBe(false);
    expect(isSafeRelativePath("/a.md")).toBe(false);
    expect(isSafeRelativePath("docs\\a.md")).toBe(false);
    expect(isSafeRelativePath("docs/../a.md")).toBe(false);
    expect(isSafeRelativePath("..")).toBe(false);
    expect(isSafeRelativePath("./a.md")).toBe(false);
    expect(isSafeRelativePath("docs//a.md")).toBe(false);
  });
});

describe("parseLastDocumentRecord / extractLastDocumentPaths", () => {
  it("合法记录返回最近打开项(数组末项)", () => {
    const record = { version: 1, relativePaths: ["a.md", "docs/b.md"] };
    expect(parseLastDocumentRecord(record)).toBe("docs/b.md");
    expect(extractLastDocumentPaths(record)).toEqual(["a.md", "docs/b.md"]);
  });

  it("单元素记录返回该元素", () => {
    expect(parseLastDocumentRecord({ version: 1, relativePaths: ["a.md"] })).toBe(
      "a.md",
    );
  });

  it("形状非法、空记录或任一项危险时整体作废", () => {
    expect(parseLastDocumentRecord(null)).toBeNull();
    expect(parseLastDocumentRecord(42)).toBeNull();
    expect(parseLastDocumentRecord({ version: 2, relativePaths: ["a.md"] })).toBeNull();
    expect(parseLastDocumentRecord({ version: 1, relativePath: "a.md" })).toBeNull();
    expect(parseLastDocumentRecord({ version: 1, relativePaths: [] })).toBeNull();
    expect(parseLastDocumentRecord({ version: 1, relativePaths: ["a.md", 7] })).toBeNull();
    expect(
      parseLastDocumentRecord({ version: 1, relativePaths: ["a.md", "../x.md"] }),
    ).toBeNull();
    expect(extractLastDocumentPaths({ version: 1, relativePaths: ["a.md", 7] })).toEqual(
      [],
    );
  });
});

describe("pushLastDocument", () => {
  it("新记录从空开始并以该路径为末项", () => {
    expect(pushLastDocument(null, "docs/a.md")).toEqual({
      version: 1,
      relativePaths: ["docs/a.md"],
    });
  });

  it("同一路径去重置顶", () => {
    const previous = { version: 1, relativePaths: ["a.md", "docs/b.md"] };
    expect(pushLastDocument(previous, "a.md")).toEqual({
      version: 1,
      relativePaths: ["docs/b.md", "a.md"],
    });
  });

  it("损坏的既有值视同空记录", () => {
    expect(pushLastDocument({ version: 9, relativePaths: ["x.md"] }, "a.md")).toEqual({
      version: 1,
      relativePaths: ["a.md"],
    });
  });

  it("超出上限淘汰最早", () => {
    const paths = Array.from(
      { length: MAX_LAST_DOCUMENTS },
      (_, index) => `d${index}.md`,
    );
    const merged = pushLastDocument(
      { version: 1, relativePaths: paths },
      "new.md",
    );
    expect(merged.relativePaths).toHaveLength(MAX_LAST_DOCUMENTS);
    expect(merged.relativePaths[0]).toBe("d1.md");
    expect(merged.relativePaths[merged.relativePaths.length - 1]).toBe("new.md");
  });
});