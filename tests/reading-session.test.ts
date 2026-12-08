import { describe, expect, it } from "vitest";
import {
  READING_SESSION_NAMESPACE,
  activeReadingDocument,
  buildReadingSession,
  parseReadingSession,
} from "../src/features/workspace/readingSession";

describe("parseReadingSession", () => {
  it("解析合法的 v1 快照", () => {
    const parsed = parseReadingSession({
      version: 1,
      documents: [
        {
          relativePath: "docs/a.md",
          contentHash: "abc123",
          scrollTop: 1234,
          selection: { anchor: 120, focus: 340 },
        },
      ],
      activeIndex: 0,
    });

    expect(parsed).toEqual({
      version: 1,
      documents: [
        {
          relativePath: "docs/a.md",
          contentHash: "abc123",
          scrollTop: 1234,
          selection: { anchor: 120, focus: 340 },
        },
      ],
      activeIndex: 0,
    });
    expect(READING_SESSION_NAMESPACE).toBe("reading-session");
  });

  it("缺省或为 null 的选区视为无选区", () => {
    const parsed = parseReadingSession({
      version: 1,
      documents: [
        { relativePath: "a.md", contentHash: "h", scrollTop: 0 },
        { relativePath: "b.md", contentHash: "h", scrollTop: 5, selection: null },
      ],
      activeIndex: 1,
    });

    expect(parsed?.documents.map((item) => item.selection)).toEqual([null, null]);
    expect(activeReadingDocument(parsed)?.relativePath).toBe("b.md");
  });

  it("版本不符视为不存在", () => {
    expect(
      parseReadingSession({
        version: 2,
        documents: [
          { relativePath: "a.md", contentHash: "h", scrollTop: 0, selection: null },
        ],
        activeIndex: 0,
      }),
    ).toBeNull();
    expect(
      parseReadingSession({ version: "1", documents: [], activeIndex: 0 }),
    ).toBeNull();
  });

  it("危险路径使整个快照作废", () => {
    const dangerous = [
      "../x.md",
      "docs/../../x.md",
      "docs\\a.md",
      "/abs.md",
      "",
      "a//b.md",
    ];
    for (const relativePath of dangerous) {
      expect(
        parseReadingSession({
          version: 1,
          documents: [
            { relativePath, contentHash: "h", scrollTop: 0, selection: null },
          ],
          activeIndex: 0,
        }),
      ).toBeNull();
    }
  });

  it("任一文档项路径危险即整体作废", () => {
    expect(
      parseReadingSession({
        version: 1,
        documents: [
          { relativePath: "a.md", contentHash: "h", scrollTop: 0, selection: null },
          { relativePath: "../b.md", contentHash: "h", scrollTop: 0, selection: null },
        ],
        activeIndex: 0,
      }),
    ).toBeNull();
  });

  it("空快照与非对象输入一律不存在", () => {
    expect(
      parseReadingSession({ version: 1, documents: [], activeIndex: 0 }),
    ).toBeNull();
    expect(parseReadingSession({})).toBeNull();
    expect(parseReadingSession(null)).toBeNull();
    expect(parseReadingSession(42)).toBeNull();
    expect(parseReadingSession("reading-session")).toBeNull();
  });

  it("documents 与 activeIndex 结构非法时整体作废", () => {
    expect(
      parseReadingSession({ version: 1, documents: "x", activeIndex: 0 }),
    ).toBeNull();
    expect(
      parseReadingSession({
        version: 1,
        documents: [{ relativePath: "a.md", contentHash: "h", scrollTop: 0 }],
        activeIndex: 1,
      }),
    ).toBeNull();
    expect(
      parseReadingSession({
        version: 1,
        documents: [{ relativePath: "a.md", contentHash: "h", scrollTop: 0 }],
        activeIndex: -1,
      }),
    ).toBeNull();
    expect(
      parseReadingSession({
        version: 1,
        documents: [null],
        activeIndex: 0,
      }),
    ).toBeNull();
    expect(
      parseReadingSession({
        version: 1,
        documents: [{ relativePath: "a.md", scrollTop: 0 }],
        activeIndex: 0,
      }),
    ).toBeNull();
  });

  it("非活动项位置越界只丢弃该项,活动项照常保留", () => {
    const parsed = parseReadingSession({
      version: 1,
      documents: [
        { relativePath: "bad.md", contentHash: "h", scrollTop: -1, selection: null },
        {
          relativePath: "ok.md",
          contentHash: "h2",
          scrollTop: 10,
          selection: { anchor: 1, focus: 4 },
        },
        { relativePath: "bad2.md", contentHash: "h", scrollTop: 1.5, selection: null },
      ],
      activeIndex: 1,
    });

    expect(parsed?.documents.map((item) => item.relativePath)).toEqual(["ok.md"]);
    expect(parsed?.activeIndex).toBe(0);
    expect(activeReadingDocument(parsed)?.scrollTop).toBe(10);
  });

  it("活动项位置越界时视为无现场", () => {
    expect(
      parseReadingSession({
        version: 1,
        documents: [
          { relativePath: "a.md", contentHash: "h", scrollTop: 0, selection: null },
          {
            relativePath: "b.md",
            contentHash: "h",
            scrollTop: 12,
            selection: { anchor: -1, focus: 3 },
          },
        ],
        activeIndex: 1,
      }),
    ).toBeNull();
    expect(
      parseReadingSession({
        version: 1,
        documents: [
          {
            relativePath: "a.md",
            contentHash: "h",
            scrollTop: Number.NaN,
            selection: null,
          },
        ],
        activeIndex: 0,
      }),
    ).toBeNull();
  });
});

describe("buildReadingSession", () => {
  it("写入单文档 v1 形状并对位置取整、钳制", () => {
    expect(
      buildReadingSession({
        relativePath: "docs/a.md",
        contentHash: "abc",
        scrollTop: 123.6,
        selection: { anchor: 1.4, focus: 9.5 },
      }),
    ).toEqual({
      version: 1,
      documents: [
        {
          relativePath: "docs/a.md",
          contentHash: "abc",
          scrollTop: 124,
          selection: { anchor: 1, focus: 10 },
        },
      ],
      activeIndex: 0,
    });

    expect(
      buildReadingSession({
        relativePath: "a.md",
        contentHash: "h",
        scrollTop: -8,
        selection: null,
      }).documents[0],
    ).toEqual({
      relativePath: "a.md",
      contentHash: "h",
      scrollTop: 0,
      selection: null,
    });
  });

  it("写入结果可被解析还原", () => {
    const built = buildReadingSession({
      relativePath: "a.md",
      contentHash: "h",
      scrollTop: 10,
      selection: { anchor: 2, focus: 5 },
    });
    expect(parseReadingSession(JSON.parse(JSON.stringify(built)))).toEqual(built);
  });
});

describe("activeReadingDocument", () => {
  it("无快照或索引越界时返回 null", () => {
    expect(activeReadingDocument(null)).toBeNull();
    expect(
      activeReadingDocument({ version: 1, documents: [], activeIndex: 0 }),
    ).toBeNull();
  });
});
