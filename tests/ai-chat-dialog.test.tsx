import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AiChatDialog, type AiChatDialogProps } from "../src/components/AiChatDialog";
import type { ChatMessage } from "../src/features/chat/useDocumentChat";

function baseProps(overrides: Partial<AiChatDialogProps> = {}): AiChatDialogProps {
  return {
    messages: [],
    inFlight: false,
    canRetry: false,
    selection: null,
    onSend: vi.fn(() => true),
    onRetry: vi.fn(),
    ...overrides,
  };
}

const MESSAGES: ChatMessage[] = [
  { id: "u1", role: "user", content: "第一条问题" },
  {
    id: "a1",
    role: "assistant",
    content: "第一条回答",
    html: "<p>第一条回答</p><pre><code>fn main() {}</code></pre>",
    truncated: true,
  },
  { id: "a2", role: "assistant", content: "密钥无效", error: true },
];

describe("AiChatDialog", () => {
  it("renders as an in-place article instead of a floating dialog", () => {
    render(<AiChatDialog {...baseProps()} />);
    const view = screen.getByTestId("ai-chat-view");
    expect(view.tagName).toBe("ARTICLE");
    expect(view).toHaveClass("markdown-body");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view).not.toHaveStyle({ position: "fixed" });
  });

  it("hides itself when inactive while preserving content", () => {
    render(<AiChatDialog {...baseProps({ active: false, messages: MESSAGES })} />);
    expect(screen.getByTestId("ai-chat-view")).toHaveAttribute("hidden");
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
  });

  it("renders messages in order with rendered answer HTML, truncation and notice", () => {
    render(<AiChatDialog {...baseProps({ messages: MESSAGES })} />);
    const log = screen.getByRole("log", { name: "问答记录" });

    expect(
      log.querySelector('[data-slot="ai-chat-text"]')?.textContent,
    ).toBe("第一条问题");
    const answer = log.querySelector('[data-slot="ai-chat-answer"]');
    expect(answer?.textContent).toContain("第一条回答");
    expect(answer?.querySelector("pre code")).not.toBeNull();
    expect(log.textContent).toContain("密钥无效");
    expect(screen.getByText("文档较长，仅引用部分内容")).toBeInTheDocument();
    expect(
      screen.getByText("提问会将当前文档内容发送给所选模型服务商。"),
    ).toBeInTheDocument();
  });

  it("falls back to plain text when the assistant HTML is missing", () => {
    render(
      <AiChatDialog
        {...baseProps({
          messages: [{ id: "a1", role: "assistant", content: "纯文本回答" }],
        })}
      />,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText("纯文本回答")).toHaveAttribute(
      "data-slot",
      "ai-chat-text",
    );
    expect(document.querySelector('[data-slot="ai-chat-answer"]')).toBeNull();
  });

  it("shows the empty hint before any turn and the selection emphasis", () => {
    render(<AiChatDialog {...baseProps({ selection: "被选中的重点段落" })} />);
    expect(screen.getByText("就当前文档提问，可连续追问。")).toBeInTheDocument();
    expect(screen.getByText("本轮重点：")).toBeInTheDocument();
    expect(screen.getByText("被选中的重点段落")).toBeInTheDocument();
  });

  it("submits a trimmed question with the selection and clears the draft", async () => {
    const onSend = vi.fn(() => true);
    const user = userEvent.setup();
    render(<AiChatDialog {...baseProps({ onSend, selection: "选中段" })} />);
    const input = screen.getByLabelText("输入问题");
    expect(input).toHaveFocus();
    const send = screen.getByRole("button", { name: "发送" });
    expect(send).toBeDisabled();

    await user.type(input, "  这个约束是什么意思？  ");
    expect(send).not.toBeDisabled();
    await user.click(send);

    expect(onSend).toHaveBeenCalledWith("这个约束是什么意思？", "选中段");
    expect(input).toHaveValue("");
  });

  it("disables sending while in flight and exposes retry only when allowed", async () => {
    const onSend = vi.fn(() => true);
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(
      <AiChatDialog
        {...baseProps({ inFlight: true, canRetry: true, onSend, onRetry })}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("正在回答…");
    const send = screen.getByRole("button", { name: "回答中…" });
    expect(send).toBeDisabled();

    const retry = screen.getByRole("button", { name: "重试" });
    expect(retry).toBeDisabled();
    await user.click(retry);
    expect(onRetry).not.toHaveBeenCalled();

    fireEvent.submit(send.closest("form") as HTMLFormElement);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("keeps the message viewport scroll position when hidden and shown again", () => {
    const { rerender } = render(
      <AiChatDialog {...baseProps({ messages: MESSAGES })} />,
    );
    const viewport = document.querySelector<HTMLElement>(
      '[data-slot="ai-chat-view"] [data-slot="scroll-area-viewport"]',
    );
    expect(viewport).not.toBeNull();
    if (!viewport) return;
    viewport.scrollTop = 140;
    rerender(<AiChatDialog {...baseProps({ active: false, messages: MESSAGES })} />);
    expect(viewport.scrollTop).toBe(140);
    rerender(<AiChatDialog {...baseProps({ messages: MESSAGES })} />);
    expect(viewport.scrollTop).toBe(140);
  });

  it("invokes retry and routes content link clicks to the controlled handler", async () => {
    const onRetry = vi.fn();
    const onContentClick = vi.fn();
    const user = userEvent.setup();
    render(
      <AiChatDialog
        {...baseProps({
          canRetry: true,
          onRetry,
          onContentClick: (event) => {
            event.preventDefault();
            onContentClick(event);
          },
          messages: [
            {
              id: "a1",
              role: "assistant",
              content: "链接",
              html: '<p><a href="https://example.com">外链</a></p>',
            },
          ],
        })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    onContentClick.mockClear();
    await user.click(screen.getByRole("link", { name: "外链" }));
    expect(onContentClick).toHaveBeenCalledTimes(1);
  });
});
