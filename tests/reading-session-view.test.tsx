import type { ComponentProps } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type {
  ReadingDocumentSnapshot,
  ReadingPosition,
} from "../src/features/workspace/readingSession";
import type { DocumentContent } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({ readImage: vi.fn() }));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="editor-host" />,
}));

import { DocumentView } from "../src/components/DocumentView";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

const DOC: DocumentContent = {
  path: "D:\\ws/doc.md",
  relativePath: "doc.md",
  content: "# hi",
  hash: "hash-1",
  eol: "lf",
  hadBom: false,
  sizeBytes: 4,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};

const noop = () => {};

type Props = ComponentProps<typeof DocumentView>;

function renderView(overrides: Partial<Props> = {}) {
  const props: Props = {
    document: DOC,
    mode: "readonly",
    html: "<p>Hello brave world</p>",
    editorText: DOC.content,
    isDirty: false,
    isSaving: false,
    conflict: null,
    previewDegraded: false,
    findQuery: "",
    findActiveIndex: -1,
    onFindResults: noop,
    onEdit: noop,
    onExitEdit: noop,
    onSave: noop,
    onEditorChange: noop,
    onReloadConflict: noop,
    onDismissConflict: noop,
    onOpenExternal: noop,
    ...overrides,
  };
  return render(
    <ReadingWidthProvider>
      <DocumentView {...props} />
    </ReadingWidthProvider>,
  );
}

function article(): HTMLElement {
  return screen.getByRole("article", { name: "文档内容：doc.md" });
}

function restoreSnapshot(
  overrides: Partial<ReadingDocumentSnapshot> = {},
): ReadingDocumentSnapshot {
  return {
    relativePath: "doc.md",
    contentHash: DOC.hash,
    scrollTop: 0,
    selection: null,
    ...overrides,
  };
}

// jsdom 没有布局:以原型桩提供可写的 scrollTop 与固定的滚动范围。
const scrollTops = new WeakMap<Element, number>();
let scrollHeight = 0;
let clientHeight = 0;
const savedDescriptors: Record<string, PropertyDescriptor | undefined> = {};

beforeAll(() => {
  for (const key of ["scrollTop", "scrollHeight", "clientHeight"]) {
    savedDescriptors[key] = Object.getOwnPropertyDescriptor(Element.prototype, key);
  }
  Object.defineProperty(Element.prototype, "scrollHeight", {
    configurable: true,
    get() {
      return scrollHeight;
    },
  });
  Object.defineProperty(Element.prototype, "clientHeight", {
    configurable: true,
    get() {
      return clientHeight;
    },
  });
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get() {
      return scrollTops.get(this) ?? 0;
    },
    set(value: number) {
      scrollTops.set(this, value);
    },
  });
});

afterAll(() => {
  for (const [key, descriptor] of Object.entries(savedDescriptors)) {
    if (descriptor) Object.defineProperty(Element.prototype, key, descriptor);
    else delete (Element.prototype as unknown as Record<string, unknown>)[key];
  }
});

beforeEach(() => {
  vi.useFakeTimers();
  scrollHeight = 1000;
  clientHeight = 400;
  window.getSelection()?.removeAllRanges();
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
});

describe("阅读现场捕获", () => {
  it("文档打开时立即上报初始现场", () => {
    const onReadingProgress = vi.fn();

    renderView({ onReadingProgress });

    expect(onReadingProgress).toHaveBeenCalledTimes(1);
    expect(onReadingProgress).toHaveBeenCalledWith({ scrollTop: 0, selection: null });
  });

  it("滚动按约 400 ms 防抖合并上报", () => {
    const onReadingProgress = vi.fn();
    renderView({ onReadingProgress });
    onReadingProgress.mockClear();
    const container = article();

    container.scrollTop = 120;
    fireEvent.scroll(container);
    act(() => vi.advanceTimersByTime(200));
    container.scrollTop = 340;
    fireEvent.scroll(container);
    act(() => vi.advanceTimersByTime(399));
    expect(onReadingProgress).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(onReadingProgress).toHaveBeenCalledTimes(1);
    expect(onReadingProgress).toHaveBeenCalledWith({ scrollTop: 340, selection: null });
  });

  it("选区变化经防抖上报文本偏移", () => {
    const onReadingProgress = vi.fn();
    renderView({ onReadingProgress });
    onReadingProgress.mockClear();
    const paragraph = article().querySelector("p");
    const text = paragraph?.firstChild;
    if (!text) throw new Error("missing text node");

    window.getSelection()?.setBaseAndExtent(text, 0, text, 5);
    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
      vi.advanceTimersByTime(400);
    });

    expect(onReadingProgress).toHaveBeenCalledWith({
      scrollTop: 0,
      selection: { anchor: 0, focus: 5 },
    });
  });

  it("编辑模式下不挂监听、不上报", () => {
    const onReadingProgress = vi.fn();
    renderView({ mode: "editing", onReadingProgress });

    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
      vi.advanceTimersByTime(1000);
    });

    expect(onReadingProgress).not.toHaveBeenCalled();
  });

  it("捕获入口在只读阅读态返回当前现场", () => {
    const captureRef: { current: (() => ReadingPosition | null) | null } = {
      current: null,
    };
    renderView({ captureRef });
    const container = article();
    container.scrollTop = 210;

    expect(captureRef.current?.()).toEqual({ scrollTop: 210, selection: null });
  });
});

describe("阅读现场还原", () => {
  it("哈希一致时应用滚动并重建选区,不抢焦点", () => {
    const onReadingProgress = vi.fn();

    renderView({
      onReadingProgress,
      restore: restoreSnapshot({
        scrollTop: 300,
        selection: { anchor: 0, focus: 5 },
      }),
    });

    expect(article().scrollTop).toBe(300);
    expect(window.getSelection()?.toString()).toBe("Hello");
    expect(document.activeElement).not.toBe(article());
    expect(onReadingProgress).toHaveBeenCalledWith({
      scrollTop: 300,
      selection: { anchor: 0, focus: 5 },
    });
  });

  it("哈希不一致时放弃选区但仍保守还原滚动", () => {
    const onReadingProgress = vi.fn();

    renderView({
      onReadingProgress,
      restore: restoreSnapshot({
        contentHash: "stale-hash",
        scrollTop: 500,
        selection: { anchor: 0, focus: 5 },
      }),
    });

    expect(article().scrollTop).toBe(500);
    expect(window.getSelection()?.toString() ?? "").toBe("");
    expect(onReadingProgress).toHaveBeenCalledWith({ scrollTop: 500, selection: null });
  });

  it("越界位置被钳制或丢弃", () => {
    const onReadingProgress = vi.fn();

    renderView({
      onReadingProgress,
      restore: restoreSnapshot({
        scrollTop: 5000,
        selection: { anchor: 0, focus: 9999 },
      }),
    });

    expect(article().scrollTop).toBe(600);
    expect(window.getSelection()?.toString() ?? "").toBe("");
    expect(onReadingProgress).toHaveBeenCalledWith({ scrollTop: 600, selection: null });
  });

  it("恢复应用前不产生 0 位置上报告", () => {
    const onReadingProgress = vi.fn();

    renderView({
      onReadingProgress,
      restore: restoreSnapshot({ scrollTop: 300 }),
    });

    expect(onReadingProgress).toHaveBeenCalledTimes(1);
    expect(onReadingProgress).toHaveBeenCalledWith({ scrollTop: 300, selection: null });
  });

  it("再次渲染同一现场不重复应用", () => {
    const restore = restoreSnapshot({ scrollTop: 300 });
    const { rerender } = renderView({ restore });
    const container = article();
    container.scrollTop = 42;

    rerender(
      <ReadingWidthProvider>
        <DocumentView
          document={DOC}
          mode="readonly"
          html="<p>Hello brave world</p>"
          editorText={DOC.content}
          isDirty={false}
          isSaving={false}
          conflict={null}
          previewDegraded={false}
          findQuery=""
          findActiveIndex={-1}
          onFindResults={noop}
          onEdit={noop}
          onExitEdit={noop}
          onSave={noop}
          onEditorChange={noop}
          onReloadConflict={noop}
          onDismissConflict={noop}
          onOpenExternal={noop}
          restore={restore}
        />
      </ReadingWidthProvider>,
    );

    expect(container.scrollTop).toBe(42);
  });
});

describe("图片加载锚定", () => {
  it("锚定期内图片加载重复应用目标偏移,用户滚动输入后停止", () => {
    renderView({
      html: "<p>Hello</p><img alt='pic' />",
      restore: restoreSnapshot({ scrollTop: 300 }),
    });
    const container = article();
    const image = container.querySelector("img");
    if (!image) throw new Error("missing image");

    container.scrollTop = 0;
    fireEvent.load(image);
    expect(container.scrollTop).toBe(300);

    fireEvent.wheel(container);
    container.scrollTop = 0;
    fireEvent.load(image);
    expect(container.scrollTop).toBe(0);
  });

  it("超时后停止锚定", () => {
    renderView({
      html: "<p>Hello</p><img alt='pic' />",
      restore: restoreSnapshot({ scrollTop: 300 }),
    });
    const container = article();
    const image = container.querySelector("img");
    if (!image) throw new Error("missing image");

    act(() => vi.advanceTimersByTime(2000));
    container.scrollTop = 0;
    fireEvent.load(image);
    expect(container.scrollTop).toBe(0);
  });
});
