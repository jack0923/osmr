import { useRef } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  DocumentContent,
  TranslatedItem,
  TranslationLookupEntry,
} from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  translationLookup: vi.fn(),
  translationTranslate: vi.fn(),
}));

vi.mock("../src/lib/toast", () => ({ notify: vi.fn() }));

import * as commands from "../src/api/commands";
import { notify } from "../src/lib/toast";
import { useDocumentTranslation } from "../src/features/translation/useDocumentTranslation";

const DOC: DocumentContent = {
  path: "/ws/doc.md",
  relativePath: "doc.md",
  content: "",
  hash: "hash-1",
  eol: "lf",
  hadBom: false,
  sizeBytes: 0,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};

function Harness({ html, doc = DOC }: { html: string; doc?: DocumentContent }) {
  const ref = useRef<HTMLDivElement>(null);
  const translation = useDocumentTranslation({
    containerRef: ref,
    document: doc,
    mode: "readonly",
    html,
  });
  return (
    <div>
      <button type="button" onClick={translation.start}>
        start
      </button>
      <button type="button" onClick={translation.showOriginal}>
        show-original
      </button>
      <button type="button" onClick={translation.showTranslated}>
        show-translated
      </button>
      <div data-testid="paper" ref={ref} dangerouslySetInnerHTML={{ __html: html }} />
      <span data-testid="phase">{translation.phase}</span>
      <span data-testid="progress">
        {translation.done}/{translation.total}
      </span>
    </div>
  );
}

function paper(): HTMLElement {
  return screen.getByTestId("paper");
}

function translated(text: string): TranslatedItem {
  return { kind: "ok", text };
}

function rect(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    width: 800,
    height,
    top,
    bottom: top + height,
    left: 0,
    right: 800,
    toJSON: () => ({}),
  } as DOMRect;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("document translation orchestration", () => {
  it("applies cached translations without sending a request", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([
      { kind: "translated", text: "你好世界" } satisfies TranslationLookupEntry,
    ]);
    render(<Harness html="<p>Hello world</p>" />);

    await user.click(screen.getByRole("button", { name: "start" }));

    await waitFor(() => expect(paper()).toHaveTextContent("你好世界"));
    expect(commands.translationTranslate).not.toHaveBeenCalled();
    expect(screen.getByTestId("phase")).toHaveTextContent("done");
    expect(screen.getByTestId("progress")).toHaveTextContent("1/1");
  });

  it("fills translations progressively group by group", async () => {
    const user = userEvent.setup();
    let resolveFirst: (items: TranslatedItem[]) => void = () => {};
    let resolveSecond: (items: TranslatedItem[]) => void = () => {};
    const first = new Promise<TranslatedItem[]>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<TranslatedItem[]>((resolve) => {
      resolveSecond = resolve;
    });
    vi.mocked(commands.translationLookup).mockResolvedValue(
      Array.from({ length: 10 }, () => null),
    );
    vi.mocked(commands.translationTranslate)
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);

    const html = Array.from(
      { length: 10 },
      (_, index) => `<p>Paragraph number ${index}</p>`,
    ).join("");
    render(<Harness html={html} />);

    await user.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(commands.translationTranslate).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveFirst(Array.from({ length: 8 }, (_, index) => translated(`译 ${index}`)));
    });

    await waitFor(() => {
      expect(paper()).toHaveTextContent("译 0");
      expect(paper()).toHaveTextContent("译 7");
      expect(paper()).toHaveTextContent("Paragraph number 8");
      expect(paper()).not.toHaveTextContent("译 8");
    });
    expect(screen.getByTestId("progress")).toHaveTextContent("8/10");

    await act(async () => {
      resolveSecond([translated("译 8"), translated("译 9")]);
    });
    await waitFor(() => {
      expect(paper()).toHaveTextContent("译 9");
      expect(screen.getByTestId("phase")).toHaveTextContent("done");
    });
  });

  it("keeps originals and reports a readable failure", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([null]);
    vi.mocked(commands.translationTranslate).mockRejectedValue({
      code: "TRANSLATION_FAILED",
      message: "翻译失败：无法连接翻译服务。",
    });
    render(<Harness html="<p>Hello world</p>" />);

    await user.click(screen.getByRole("button", { name: "start" }));

    await waitFor(() => expect(screen.getByTestId("phase")).toHaveTextContent("error"));
    expect(paper()).toHaveTextContent("Hello world");
    expect(notify).toHaveBeenCalledWith({
      kind: "danger",
      message: "翻译失败：无法连接翻译服务。",
    });
  });

  it("switches between original and translated views without new requests", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([
      { kind: "translated", text: "你好世界" },
    ]);
    render(<Harness html="<p>Hello world</p>" />);

    await user.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(paper()).toHaveTextContent("你好世界"));

    await user.click(screen.getByRole("button", { name: "show-original" }));
    expect(paper()).toHaveTextContent("Hello world");
    expect(screen.getByTestId("phase")).toHaveTextContent("done");

    await user.click(screen.getByRole("button", { name: "show-translated" }));
    expect(paper()).toHaveTextContent("你好世界");
    expect(commands.translationTranslate).not.toHaveBeenCalled();
  });

  it("reports when there is nothing to translate", async () => {
    const user = userEvent.setup();
    render(<Harness html="<p>这是已经中文的段落</p>" />);

    await user.click(screen.getByRole("button", { name: "start" }));

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith({
        kind: "success",
        message: "没有需要翻译的内容",
      }),
    );
    expect(screen.getByTestId("phase")).toHaveTextContent("idle");
    expect(commands.translationLookup).not.toHaveBeenCalled();
  });

  it("cancels in-flight work when the document changes", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([null]);
    let resolveTranslate: (items: TranslatedItem[]) => void = () => {};
    vi.mocked(commands.translationTranslate).mockReturnValue(
      new Promise<TranslatedItem[]>((resolve) => {
        resolveTranslate = resolve;
      }),
    );

    const { rerender } = render(<Harness html="<p>Old text here</p>" />);
    await user.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(commands.translationTranslate).toHaveBeenCalledTimes(1));

    const nextDoc = { ...DOC, path: "/ws/next.md", hash: "hash-2" };
    rerender(<Harness html="<p>New document text</p>" doc={nextDoc} />);

    await act(async () => {
      resolveTranslate([translated("旧译文")]);
    });

    await waitFor(() => expect(screen.getByTestId("phase")).toHaveTextContent("idle"));
    expect(paper()).toHaveTextContent("New document text");
    expect(paper()).not.toHaveTextContent("旧译文");
  });

  it("restores originals for inline-markup documents", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([
      { kind: "translated", text: "翻译演示" },
      {
        kind: "translated",
        text: "本段说明翻译缓存的工作原理。每个文本片段都通过内容哈希值进行缓存。",
      },
      { kind: "translated", text: "下方的代码块保持不变。" },
      { kind: "translated", text: "诸如“”之类的链接" },
      { kind: "translated", text: "会保留其地址。" },
      { kind: "translated", text: "功能" },
      { kind: "translated", text: "状态" },
    ]);
    const html = `
      <h1>Translation Demo</h1>
      <p>This paragraph explains how the translation cache works. Each text segment is cached by content hash.</p>
      <ul><li>The code block below stays unchanged.</li></ul>
      <p>Links such as <a href="https://example.com">OpenSpec</a> keep their address.</p>
      <table><thead><tr><th>Feature</th><th>Status</th></tr></thead><tbody><tr><td>Progressive translation</td><td>Ready</td></tr></tbody></table>
      <pre>npm run verify:quick</pre>
    `;
    render(<Harness html={html} />);

    await user.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => expect(paper()).toHaveTextContent("翻译演示"));

    await user.click(screen.getByRole("button", { name: "show-original" }));
    expect(paper()).toHaveTextContent("Translation Demo");
    expect(paper()).toHaveTextContent(
      "This paragraph explains how the translation cache works. Each text segment is cached by content hash.",
    );
    expect(paper()).toHaveTextContent("Links such as OpenSpec keep their address.");
    expect(paper()).toHaveTextContent("Feature");
    expect(paper()).toHaveTextContent("npm run verify:quick");

    await user.click(screen.getByRole("button", { name: "show-translated" }));
    expect(paper()).toHaveTextContent("翻译演示");
  });

  it("resumes only the missing segments after a partial failure", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([null, null, null]);
    vi.mocked(commands.translationTranslate).mockResolvedValueOnce([
      translated("甲"),
      translated("乙"),
      { kind: "failed", text: null },
    ]);
    render(<Harness html="<p>Alpha block</p><p>Beta block</p><p>Gamma block</p>" />);

    await user.click(screen.getByRole("button", { name: "start" }));
    await waitFor(() => {
      expect(paper()).toHaveTextContent("甲");
      expect(paper()).toHaveTextContent("乙");
      expect(paper()).toHaveTextContent("Gamma block");
    });
    await waitFor(() =>
      expect(screen.getByTestId("phase")).toHaveTextContent("partial"),
    );
    expect(screen.getByTestId("progress")).toHaveTextContent("2/3");

    vi.mocked(commands.translationLookup).mockResolvedValue([null]);
    vi.mocked(commands.translationTranslate).mockResolvedValueOnce([translated("丙")]);

    await user.click(screen.getByRole("button", { name: "show-translated" }));
    await waitFor(() => expect(paper()).toHaveTextContent("丙"));

    const lastCall = vi.mocked(commands.translationTranslate).mock.calls.at(-1);
    expect(lastCall?.[0]).toEqual(["Gamma block"]);
    await waitFor(() => expect(screen.getByTestId("phase")).toHaveTextContent("done"));
  });

  it("keeps the reading anchor stable when translated blocks reflow", async () => {
    const user = userEvent.setup();
    vi.mocked(commands.translationLookup).mockResolvedValue([null, null]);
    vi.mocked(commands.translationTranslate).mockResolvedValue([
      translated("译 一"),
      translated("译 二"),
    ]);
    render(<Harness html="<p>Hello world</p><p>Second block</p>" />);

    const article = paper();
    const children = Array.from(article.children) as HTMLElement[];
    const heightOf = (element: HTMLElement) =>
      element.textContent?.includes("译") ? 200 : 100;
    article.getBoundingClientRect = () => rect(0, 400);
    for (const child of children) {
      child.getBoundingClientRect = () => {
        let top = -article.scrollTop;
        for (const sibling of children) {
          if (sibling === child) break;
          top += heightOf(sibling);
        }
        return rect(top, heightOf(child));
      };
    }
    article.scrollTop = 100;

    await user.click(screen.getByRole("button", { name: "start" }));

    await waitFor(() => expect(paper()).toHaveTextContent("译 一"));
    expect(article.scrollTop).toBe(200);
  });
});
