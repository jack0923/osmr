import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AiChatDialog, type AiChatDialogProps } from "../src/components/AiChatDialog";
import { ChatDialogProvider } from "../src/features/chat/ChatDialogContext";
import type { ChatMessage } from "../src/features/chat/useDocumentChat";

function baseProps(overrides: Partial<AiChatDialogProps> = {}): AiChatDialogProps {
  return {
    open: true,
    onClose: vi.fn(),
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
    truncated: true,
  },
  { id: "a2", role: "assistant", content: "密钥无效", error: true },
];

describe("AiChatDialog", () => {
  it("renders nothing when closed and dialog content when open", () => {
    const { rerender } = render(<AiChatDialog {...baseProps({ open: false })} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(<AiChatDialog {...baseProps()} />);
    expect(screen.getByRole("dialog", { name: "文档问答" })).toBeInTheDocument();
  });

  it("renders messages in order with truncation and outbound notice", () => {
    render(<AiChatDialog {...baseProps({ messages: MESSAGES })} />);
    const log = screen.getByRole("log", { name: "问答记录" });
    const texts = Array.from(log.querySelectorAll(".ai-chat-text")).map(
      (node) => node.textContent,
    );
    expect(texts).toEqual(["第一条问题", "第一条回答", "密钥无效"]);
    expect(screen.getByText("文档较长，仅引用部分内容")).toBeInTheDocument();
    expect(
      screen.getByText("提问会将当前文档内容发送给所选模型服务商。"),
    ).toBeInTheDocument();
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

  it("invokes retry and closes on Escape or close button", async () => {
    const onRetry = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<AiChatDialog {...baseProps({ canRetry: true, onRetry, onClose })} />);
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "关闭问答对话框" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("drags within viewport bounds and keeps the position across reopen", () => {
    const { rerender } = render(
      <ChatDialogProvider>
        <AiChatDialog {...baseProps()} />
      </ChatDialogProvider>,
    );
    const header = screen.getByText("文档问答").closest("header") as HTMLElement;
    const dialog = screen.getByRole("dialog");

    fireEvent.pointerDown(header, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(header, {
      pointerId: 1,
      clientX: 5000,
      clientY: 5000,
    });
    // 1024x768 视口：380x480 面板的最大 left/top 为 628/272。
    fireEvent.pointerMove(header, {
      pointerId: 1,
      clientX: 5000,
      clientY: 5000,
    });
    expect(dialog).toHaveStyle({ left: "628px", top: "272px" });

    fireEvent.pointerMove(header, {
      pointerId: 1,
      clientX: -5000,
      clientY: -5000,
    });
    expect(dialog).toHaveStyle({ left: "16px", top: "16px" });
    fireEvent.pointerUp(header, { pointerId: 1 });

    fireEvent.pointerDown(header, {
      button: 0,
      pointerId: 2,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(header, {
      pointerId: 2,
      clientX: 1000,
      clientY: 1000,
    });
    fireEvent.pointerUp(header, { pointerId: 2 });
    // 拖动起点为 (16,16)，加 (1000,1000) 后仍收回右下边界。
    expect(dialog).toHaveStyle({ left: "628px", top: "272px" });
    const left = dialog.style.left;
    const top = dialog.style.top;
    expect(left).not.toBe("");
    expect(top).not.toBe("");

    rerender(
      <ChatDialogProvider>
        <AiChatDialog {...baseProps({ open: false })} />
      </ChatDialogProvider>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <ChatDialogProvider>
        <AiChatDialog {...baseProps()} />
      </ChatDialogProvider>,
    );
    expect(screen.getByRole("dialog").style.left).toBe(left);
    expect(screen.getByRole("dialog").style.top).toBe(top);
  });
});
