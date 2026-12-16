import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { LoaderCircle, RotateCcw, X } from "lucide-react";
import {
  CHAT_DIALOG_MARGIN,
  clampChatPosition,
  type ChatPosition,
} from "../features/chat/chatPosition";
import { useChatDialogPosition } from "../features/chat/ChatDialogContext";
import type { ChatMessage } from "../features/chat/useDocumentChat";

export interface AiChatDialogProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  inFlight: boolean;
  canRetry: boolean;
  /** 本轮提问的重点选中段；没有时仅以全文为上下文。 */
  selection: string | null;
  /** 返回 true 表示已受理（调用方据此清空输入框）；false 表示被忽略。 */
  onSend: (question: string, selection: string | null) => boolean;
  onRetry: () => void;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
}

/**
 * 悬浮文档问答对话框：标题栏可拖动、默认停靠右下角、不进入正文布局流。
 * 输入区常驻外发提示；回答中禁用发送；支持 Escape 关闭与焦点可达。
 */
export function AiChatDialog({
  open,
  onClose,
  messages,
  inFlight,
  canRetry,
  selection,
  onSend,
  onRetry,
}: AiChatDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [draft, setDraft] = useState("");
  const { position, setPosition } = useChatDialogPosition();

  // 打开时把焦点放进输入框，便于键盘直接提问；不抢正文选区。
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  // 打开时与窗口缩放后把已拖动的位置收回可视范围。
  useEffect(() => {
    if (!open || !position) return;
    const reclamp = () => {
      if (typeof window === "undefined") return;
      const clamped = clampChatPosition(
        position.left,
        position.top,
        window.innerWidth,
        window.innerHeight,
      );
      if (clamped.left !== position.left || clamped.top !== position.top) {
        setPosition(clamped);
      }
    };
    reclamp();
    window.addEventListener("resize", reclamp);
    return () => window.removeEventListener("resize", reclamp);
  }, [open, position, setPosition]);

  const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) return;
    const rect = dialogRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointerId = event.pointerId ?? 0;
    const origin =
      typeof window === "undefined"
        ? { left: rect.left, top: rect.top }
        : clampChatPosition(rect.left, rect.top, window.innerWidth, window.innerHeight);
    dragRef.current = {
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: origin.left,
      originTop: origin.top,
    };
    const header = headerRef.current;
    if (header && typeof header.setPointerCapture === "function") {
      try {
        header.setPointerCapture(pointerId);
      } catch {
        // 某些环境不支持指针捕获：仍可依赖普通指针事件拖动。
      }
    }
    event.preventDefault();
  };

  const moveTo = (event: PointerEvent<HTMLElement>): ChatPosition | null => {
    const drag = dragRef.current;
    if (!drag) return null;
    const pointerId = event.pointerId ?? 0;
    if (pointerId !== drag.pointerId) return null;
    if (typeof window === "undefined") return null;
    return clampChatPosition(
      drag.originLeft + (event.clientX - drag.startX),
      drag.originTop + (event.clientY - drag.startY),
      window.innerWidth,
      window.innerHeight,
    );
  };

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    const next = moveTo(event);
    if (next) setPosition(next);
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pointerId = event.pointerId ?? 0;
    if (pointerId !== drag.pointerId) return;
    dragRef.current = null;
    const header = headerRef.current;
    if (header && typeof header.releasePointerCapture === "function") {
      try {
        header.releasePointerCapture(pointerId);
      } catch {
        // 捕获已释放或环境不支持，忽略。
      }
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const question = draft.trim();
    if (!question || inFlight) return;
    const accepted = onSend(question, selection);
    if (accepted) setDraft("");
  };

  if (!open) return null;

  const style: CSSProperties = position
    ? { left: position.left, top: position.top }
    : { right: CHAT_DIALOG_MARGIN, bottom: CHAT_DIALOG_MARGIN };

  const canSubmit = !inFlight && draft.trim().length > 0;

  return (
    <div
      ref={dialogRef}
      className="ai-chat-dialog"
      role="dialog"
      aria-labelledby={titleId}
      style={style}
      onKeyDown={handleKeyDown}
      data-testid="ai-chat-dialog"
    >
      <header
        ref={headerRef}
        className="ai-chat-header"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <h2 id={titleId} className="ai-chat-title">
          文档问答
        </h2>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="关闭问答对话框"
        >
          <X size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </header>

      <div
        className="ai-chat-messages"
        role="log"
        aria-live="polite"
        aria-label="问答记录"
      >
        {messages.length === 0 ? (
          <p className="ai-chat-empty">就当前文档提问，可连续追问。</p>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`ai-chat-message ai-chat-message-${message.role}${
                message.error ? " ai-chat-message-error" : ""
              }`}
            >
              <span className="ai-chat-role">
                {message.role === "user" ? "你" : "AI"}
              </span>
              <p className="ai-chat-text">{message.content}</p>
              {message.truncated ? (
                <span className="ai-chat-truncated">文档较长，仅引用部分内容</span>
              ) : null}
            </div>
          ))
        )}
        {inFlight ? (
          <div className="ai-chat-pending" role="status">
            <LoaderCircle
              className="spinner"
              size={14}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>正在回答…</span>
          </div>
        ) : null}
      </div>

      <form className="ai-chat-form" onSubmit={submit}>
        {selection ? (
          <div className="ai-chat-selection">
            <span className="ai-chat-selection-label">本轮重点：</span>
            <span className="ai-chat-selection-text">{selection}</span>
          </div>
        ) : null}
        <textarea
          ref={inputRef}
          className="ai-chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="输入关于当前文档的问题…"
          aria-label="输入问题"
          rows={2}
        />
        <div className="ai-chat-actions">
          {canRetry ? (
            <button
              type="button"
              className="button ai-chat-retry"
              onClick={onRetry}
              disabled={inFlight}
            >
              <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
              重试
            </button>
          ) : null}
          <button
            type="submit"
            className="button primary ai-chat-send"
            disabled={!canSubmit}
          >
            {inFlight ? "回答中…" : "发送"}
          </button>
        </div>
        <p className="ai-chat-notice">提问会将当前文档内容发送给所选模型服务商。</p>
      </form>
    </div>
  );
}

export default AiChatDialog;
