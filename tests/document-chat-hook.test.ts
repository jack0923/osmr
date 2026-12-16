import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatAnswer } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  aiChatAsk: vi.fn(),
  renderMarkdownInline: vi.fn(),
}));

import { aiChatAsk, renderMarkdownInline } from "../src/api/commands";
import { useDocumentChat } from "../src/features/chat/useDocumentChat";

const ask = vi.mocked(aiChatAsk);
const renderInline = vi.mocked(renderMarkdownInline);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function docOne() {
  return { documentId: "ws/doc-1.md|hash-1", content: "# 标题\n正文约束。" };
}

beforeEach(() => {
  vi.clearAllMocks();
  renderInline.mockImplementation(async (content: string) => ({
    html: `<p>${content}</p>`,
  }));
});

describe("useDocumentChat", () => {
  it("appends turns, keeps multi-turn history and sends only text without path", async () => {
    ask.mockResolvedValueOnce({ text: "答一", truncated: false });
    const { result } = renderHook(() => useDocumentChat(docOne()));

    let accepted = false;
    act(() => {
      accepted = result.current.send("第一问", "  正文约束。 ");
    });
    expect(accepted).toBe(true);
    expect(result.current.inFlight).toBe(true);

    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith({
      question: "第一问",
      context: "# 标题\n正文约束。",
      selection: "正文约束。",
      history: [],
    });
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "第一问",
    });
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      content: "答一",
      truncated: false,
    });
    expect(result.current.inFlight).toBe(false);

    ask.mockResolvedValueOnce({ text: "答二", truncated: true });
    act(() => {
      result.current.send("第二问");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(4));

    const secondRequest = ask.mock.calls[1][0];
    expect(secondRequest).toEqual({
      question: "第二问",
      context: "# 标题\n正文约束。",
      selection: null,
      history: [
        { role: "user", content: "第一问" },
        { role: "assistant", content: "答一" },
      ],
    });
    expect(Object.keys(secondRequest).sort()).toEqual([
      "context",
      "history",
      "question",
      "selection",
    ]);
    expect(JSON.stringify(secondRequest)).not.toContain("doc-1.md");
    expect(result.current.messages[3].truncated).toBe(true);
  });

  it("blocks duplicate sends while a request is in flight", async () => {
    const pending = deferred<AiChatAnswer>();
    ask.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useDocumentChat(docOne()));

    let accepted = false;
    act(() => {
      accepted = result.current.send("问题一");
    });
    expect(accepted).toBe(true);
    expect(result.current.inFlight).toBe(true);

    let duplicate = true;
    act(() => {
      duplicate = result.current.send("问题二");
    });
    expect(duplicate).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.current.messages).toHaveLength(1);

    await act(async () => {
      pending.resolve({ text: "回答", truncated: false });
      await pending.promise;
    });
    expect(result.current.inFlight).toBe(false);
    expect(result.current.messages).toHaveLength(2);
  });

  it("ignores blank questions without issuing a request", () => {
    const { result } = renderHook(() => useDocumentChat(docOne()));
    let accepted = true;
    act(() => {
      accepted = result.current.send("   ");
    });
    expect(accepted).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    expect(result.current.messages).toEqual([]);
  });

  it("keeps conversation on failure and retries only the failed question", async () => {
    ask.mockRejectedValueOnce({ code: "AI_AUTH_FAILED", message: "bad key" });
    const { result } = renderHook(() => useDocumentChat(docOne()));

    act(() => {
      result.current.send("会失败的问题", "选区");
    });
    await waitFor(() => expect(result.current.canRetry).toBe(true));
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      error: true,
    });
    expect(result.current.messages[1].content).toContain("密钥");

    ask.mockResolvedValueOnce({ text: "重试成功", truncated: false });
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.messages[1].content).toBe("重试成功"));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1][0]).toEqual({
      question: "会失败的问题",
      context: "# 标题\n正文约束。",
      selection: "选区",
      history: [],
    });
    expect(result.current.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(result.current.canRetry).toBe(false);
  });

  it("renders assistant answers to HTML, caches by content and falls back on failure", async () => {
    ask.mockResolvedValueOnce({ text: "**重点**", truncated: false });
    const { result } = renderHook(() => useDocumentChat(docOne()));

    act(() => {
      result.current.send("第一问");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(result.current.messages[1].html).toBe("<p>**重点**</p>");
    expect(renderInline).toHaveBeenCalledWith("**重点**");

    // 同一回答内容再次出现时复用缓存，不重复请求渲染。
    ask.mockResolvedValueOnce({ text: "**重点**", truncated: false });
    act(() => {
      result.current.send("第二问");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(4));
    expect(renderInline).toHaveBeenCalledTimes(1);
    expect(result.current.messages[3].html).toBe("<p>**重点**</p>");

    // 渲染失败不阻断对话：保留纯文本内容，html 缺失。
    ask.mockResolvedValueOnce({ text: "纯文本", truncated: false });
    renderInline.mockRejectedValueOnce(new Error("render failed"));
    act(() => {
      result.current.send("第三问");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(6));
    expect(result.current.messages[5].content).toBe("纯文本");
    expect(result.current.messages[5].html).toBeUndefined();
    expect(result.current.inFlight).toBe(false);
  });

  it("drops a late response after switching documents and resets the session", async () => {
    const pending = deferred<AiChatAnswer>();
    ask.mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderHook(
      ({ documentId, content }) => useDocumentChat({ documentId, content }),
      {
        initialProps: {
          documentId: "ws/old.md|hash-old",
          content: "旧文档正文",
        },
      },
    );

    act(() => {
      result.current.send("旧问题");
    });
    expect(result.current.inFlight).toBe(true);

    rerender({
      documentId: "ws/new.md|hash-new",
      content: "新文档正文",
    });
    expect(result.current.messages).toEqual([]);
    expect(result.current.inFlight).toBe(false);

    await act(async () => {
      pending.resolve({ text: "旧文档的回答", truncated: false });
      await pending.promise;
    });
    expect(result.current.messages).toEqual([]);
    expect(result.current.inFlight).toBe(false);

    ask.mockResolvedValueOnce({ text: "新回答", truncated: false });
    act(() => {
      result.current.send("新问题");
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(ask.mock.calls[1][0]).toMatchObject({
      question: "新问题",
      context: "新文档正文",
      history: [],
    });
  });
});
