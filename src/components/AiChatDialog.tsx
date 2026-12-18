import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { RotateCcw } from "lucide-react";
import { Alert, Button, ScrollArea, Spinner, Textarea } from "@/components/ui";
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
      className="markdown-body flex min-h-0 flex-1 flex-col overflow-hidden"
      data-slot="ai-chat-view"
      aria-label="文档问答"
      data-testid="ai-chat-view"
      hidden={!active}
      onClick={onContentClick}
    >
      <ScrollArea className="min-h-0 flex-1" viewportClassName="pr-1">
        <div
          className="flex flex-col gap-4"
          data-slot="ai-chat-messages"
          role="log"
          aria-live="polite"
          aria-label="问答记录"
        >
          {messages.length === 0 ? (
            <p className="m-0 text-text-muted" data-slot="ai-chat-empty">
              就当前文档提问，可连续追问。
            </p>
          ) : (
            messages.map((message) => (
              <div
                key={message.id}
                className="flex flex-col gap-0.5"
                data-slot="ai-chat-message"
                data-role={message.role}
                data-error={message.error ? "true" : undefined}
              >
                <p
                  className="m-0 font-semibold text-text-soft"
                  data-slot="ai-chat-role"
                >
                  {message.role === "user" ? "你" : "AI"}
                </p>
                {message.role === "assistant" && message.html && !message.error ? (
                  <div
                    data-slot="ai-chat-answer"
                    dangerouslySetInnerHTML={{ __html: message.html }}
                  />
                ) : (
                  <p
                    className={
                      message.error
                        ? "m-0 whitespace-pre-wrap break-words text-destructive"
                        : "m-0 whitespace-pre-wrap break-words"
                    }
                    data-slot="ai-chat-text"
                  >
                    {message.content}
                  </p>
                )}
                {message.truncated ? (
                  <p
                    className="m-0 border-l-2 border-notice pl-2 text-notice"
                    data-slot="ai-chat-truncated"
                  >
                    文档较长，仅引用部分内容
                  </p>
                ) : null}
              </div>
            ))
          )}
          {inFlight ? (
            <Alert
              variant="default"
              role="status"
              className="items-center justify-start gap-1.5 border-0 bg-transparent px-0 py-0 text-text-soft"
            >
              <Spinner aria-hidden="true" className="size-4" />
              <span>正在回答…</span>
            </Alert>
          ) : null}
        </div>
      </ScrollArea>

      <form
        className="mt-4 flex flex-none flex-col gap-2 border-t border-border pt-3"
        onSubmit={submit}
      >
        {selection ? (
          <div
            className="flex gap-1.5 border-l-2 border-notice bg-notice-soft/55 px-2.5 py-1 text-notice"
            data-slot="ai-chat-selection"
          >
            <span className="flex-none font-semibold">本轮重点：</span>
            <span className="min-w-0 break-words">{selection}</span>
          </div>
        ) : null}
        <Textarea
          ref={inputRef}
          className="min-h-16 resize-none"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="输入关于当前文档的问题…"
          aria-label="输入问题"
          rows={2}
        />
        <div className="flex items-center justify-end gap-2">
          {canRetry ? (
            <Button
              type="button"
              variant="outline"
              className="mr-auto"
              onClick={onRetry}
              disabled={inFlight}
            >
              <RotateCcw aria-hidden="true" />
              重试
            </Button>
          ) : null}
          <Button type="submit" variant="default" disabled={!canSubmit}>
            {inFlight ? "回答中…" : "发送"}
          </Button>
        </div>
        <p className="m-0 text-dialog-hint leading-normal text-text-muted">
          提问会将当前文档内容发送给所选模型服务商。
        </p>
      </form>
    </article>
  );
}

export default AiChatDialog;
