import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { LoaderCircle, RotateCcw } from "lucide-react";
import { Alert, Button, Textarea } from "@/components/ui";
import type { ChatMessage } from "../features/chat/useDocumentChat";

export interface AiChatDialogProps {
  messages: ChatMessage[];
  inFlight: boolean;
  canRetry: boolean;
  /** 本轮提问的重点选中段；没有时仅以全文为上下文。 */
  selection: string | null;
  /** 返回 true 表示已受理（调用方据此清空输入框）；false 表示被忽略。 */
  onSend: (question: string, selection: string | null) => boolean;
  onRetry: () => void;
  /** 当前视图是否显示；隐藏时保留草稿与滚动位置。 */
  active?: boolean;
  /** 回答内容中的链接点击交由外层受控处理，不导航 WebView。 */
  onContentClick?: (event: MouseEvent<HTMLElement>) => void;
}

/**
 * 与原文互斥的原位问答视图：占用与原文相同的阅读纸面与正文排版。
 * 用户问题按纯文本换行呈现；助手回答注入经安全净化的 Markdown HTML。
 * 输入区常驻外发提示；回答中禁用发送；支持键盘直接提问与失败重试。
 */
export function AiChatDialog({
  messages,
  inFlight,
  canRetry,
  selection,
  onSend,
  onRetry,
  active = true,
  onContentClick,
}: AiChatDialogProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");

  // 进入问答视图时把焦点放进输入框，便于键盘直接提问。
  useEffect(() => {
    if (!active) return;
    inputRef.current?.focus();
  }, [active]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const question = draft.trim();
    if (!question || inFlight) return;
    const accepted = onSend(question, selection);
    if (accepted) setDraft("");
  };

  const canSubmit = !inFlight && draft.trim().length > 0;

  return (
    <article
      className="markdown-body ai-chat-view"
      aria-label="文档问答"
      data-testid="ai-chat-view"
      hidden={!active}
      onClick={onContentClick}
    >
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
              <p className="ai-chat-role">
                {message.role === "user" ? "你" : "AI"}
              </p>
              {message.role === "assistant" && message.html && !message.error ? (
                <div
                  className="ai-chat-answer"
                  dangerouslySetInnerHTML={{ __html: message.html }}
                />
              ) : (
                <p className="ai-chat-text">{message.content}</p>
              )}
              {message.truncated ? (
                <p className="ai-chat-truncated">文档较长，仅引用部分内容</p>
              ) : null}
            </div>
          ))
        )}
        {inFlight ? (
          <Alert
            variant="status"
            size="plain"
            role="status"
            className="justify-start gap-1.5"
          >
            <LoaderCircle
              className="spinner"
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>正在回答…</span>
          </Alert>
        ) : null}
      </div>

      <form className="ai-chat-form" onSubmit={submit}>
        {selection ? (
          <div className="ai-chat-selection">
            <span className="ai-chat-selection-label">本轮重点：</span>
            <span className="ai-chat-selection-text">{selection}</span>
          </div>
        ) : null}
        <Textarea
          ref={inputRef}
          size="chat"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="输入关于当前文档的问题…"
          aria-label="输入问题"
          rows={2}
        />
        <div className="ai-chat-actions">
          {canRetry ? (
            <Button
              type="button"
              className="mr-auto"
              onClick={onRetry}
              disabled={inFlight}
            >
              <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
              重试
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            disabled={!canSubmit}
          >
            {inFlight ? "回答中…" : "发送"}
          </Button>
        </div>
        <Alert variant="status" size="plain">
          提问会将当前文档内容发送给所选模型服务商。
        </Alert>
      </form>
    </article>
  );
}

export default AiChatDialog;
