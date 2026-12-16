// 单篇文档的问答会话：消息列表、进行中状态、失败重试与在途响应丢弃。
// 上下文只由当前文档正文与选中段拼装，不携带路径或工作区身份；
// 会话只存在于内存，不写入 localStorage。

import { useCallback, useEffect, useRef, useState } from "react";
import { aiChatAsk, renderMarkdownInline } from "../../api/commands";
import { errorMessage, isAppError } from "../../lib/errors";
import type { AiChatMessage } from "../../types/ipc";
import { aiErrorMessage } from "../settings/aiModel";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** 助手回答经内联安全渲染后的 HTML；缺失时回退纯文本呈现。 */
  html?: string;
  /** 助手消息为可读失败提示（可重试）。 */
  error?: boolean;
  /** 后端返回上下文被裁剪。 */
  truncated?: boolean;
}

export interface UseDocumentChatOptions {
  /** 当前文档身份；null 表示当前形态不提供问答（YAML 等）。 */
  documentId: string | null;
  /** 当前文档正文全文（原始 Markdown，不含路径）。 */
  content: string;
}

export interface UseDocumentChatResult {
  messages: ChatMessage[];
  inFlight: boolean;
  canRetry: boolean;
  /** 发送提问；空问题或进行中返回 false 且不产生请求。 */
  send: (question: string, selection?: string | null) => boolean;
  /** 重试最近一次失败提问，不重复发送已成功的历史。 */
  retry: () => void;
}

function describeError(error: unknown): string {
  if (isAppError(error)) {
    const local = aiErrorMessage(error.code);
    if (local) return local;
  }
  return errorMessage(error);
}

interface PendingFailure {
  question: string;
  selection: string | null;
}

export function useDocumentChat({
  documentId,
  content,
}: UseDocumentChatOptions): UseDocumentChatResult {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inFlight, setInFlight] = useState(false);
  const [failed, setFailed] = useState<PendingFailure | null>(null);

  const mounted = useRef(true);
  // 文档身份代数：切换文档即失效，旧请求返回时被丢弃。
  const generation = useRef(0);
  // 已完成轮次，仅用于拼装下一轮请求的历史消息。
  const completed = useRef<AiChatMessage[]>([]);
  const inFlightRef = useRef(false);
  const messageSeq = useRef(0);
  // 按回答内容缓存渲染后的 HTML；文档切换时随会话一并清空。
  const renderCache = useRef(new Map<string, string | null>());
  const contentRef = useRef(content);
  contentRef.current = content;
  const previousDocument = useRef(documentId);
  // 已生效的文档身份：切换后的首帧渲染即返回空会话，避免旧文档消息闪现。
  const activeDocument = useRef(documentId);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, []);

  useEffect(() => {
    if (previousDocument.current === documentId) return;
    previousDocument.current = documentId;
    activeDocument.current = documentId;
    generation.current += 1;
    completed.current = [];
    renderCache.current.clear();
    inFlightRef.current = false;
    setMessages([]);
    setFailed(null);
    setInFlight(false);
  }, [documentId]);

  const request = useCallback(
    (rawQuestion: string, selection: string | null, appendUser: boolean) => {
      const question = rawQuestion.trim();
      if (!question || inFlightRef.current) return false;
      const runGeneration = generation.current;
      const history = completed.current.map((message) => ({ ...message }));
      const context = contentRef.current;
      const normalizedSelection =
        selection && selection.trim().length > 0 ? selection.trim() : null;

      inFlightRef.current = true;
      setInFlight(true);
      setFailed(null);
      setMessages((previous) => {
        // 重试只保留已有对话并去掉上一条失败气泡，不重复追加同一提问。
        if (!appendUser) {
          return previous.filter(
            (message) => !(message.role === "assistant" && message.error),
          );
        }
        messageSeq.current += 1;
        return [
          ...previous,
          {
            id: `user-${messageSeq.current}`,
            role: "user",
            content: question,
          },
        ];
      });

      void (async () => {
        try {
          const answer = await aiChatAsk({
            question,
            context,
            selection: normalizedSelection,
            history,
          });
          if (!mounted.current || generation.current !== runGeneration) return;
          let html: string | undefined;
          const cache = renderCache.current;
          const cached = cache.get(answer.text);
          if (cached !== undefined) {
            html = cached ?? undefined;
          } else {
            try {
              const rendered = await renderMarkdownInline(answer.text);
              cache.set(answer.text, rendered.html);
              html = rendered.html;
            } catch {
              // 渲染失败不阻断对话：回退纯文本呈现。
              cache.set(answer.text, null);
            }
          }
          if (!mounted.current || generation.current !== runGeneration) return;
          completed.current = [
            ...history,
            { role: "user", content: question },
            { role: "assistant", content: answer.text },
          ];
          messageSeq.current += 1;
          setMessages((previous) => [
            ...previous,
            {
              id: `assistant-${messageSeq.current}`,
              role: "assistant",
              content: answer.text,
              html,
              truncated: answer.truncated,
            },
          ]);
          inFlightRef.current = false;
          setInFlight(false);
        } catch (error) {
          if (!mounted.current || generation.current !== runGeneration) return;
          messageSeq.current += 1;
          setMessages((previous) => [
            ...previous,
            {
              id: `assistant-${messageSeq.current}`,
              role: "assistant",
              content: describeError(error),
              error: true,
            },
          ]);
          setFailed({ question, selection: normalizedSelection });
          inFlightRef.current = false;
          setInFlight(false);
        }
      })();
      return true;
    },
    [],
  );

  const send = useCallback(
    (question: string, selection?: string | null) =>
      request(question, selection ?? null, true),
    [request],
  );

  const retry = useCallback(() => {
    if (!failed || inFlightRef.current) return;
    request(failed.question, failed.selection, false);
  }, [failed, request]);

  const sameDocument = activeDocument.current === documentId;
  return {
    messages: sameDocument ? messages : [],
    inFlight: sameDocument && inFlight,
    canRetry: sameDocument && failed !== null && !inFlight,
    send,
    retry,
  };
}

export default useDocumentChat;
