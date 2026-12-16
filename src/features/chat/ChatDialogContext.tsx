// 悬浮对话框位置的会话内共享状态：Provider 挂在应用根部，使切换文档
// 导致阅读视图重挂时仍保持上次拖到的位置；不写入 localStorage（设计 D3）。

import { createContext, useContext, useState, type ReactNode } from "react";
import type { ChatPosition } from "./chatPosition";

export interface ChatDialogContextValue {
  /** null 表示尚未拖动，按默认右下角停靠。 */
  position: ChatPosition | null;
  setPosition: (position: ChatPosition | null) => void;
}

const ChatDialogContext = createContext<ChatDialogContextValue | null>(null);

export function ChatDialogProvider({ children }: { children: ReactNode }) {
  const [position, setPosition] = useState<ChatPosition | null>(null);
  return (
    <ChatDialogContext.Provider value={{ position, setPosition }}>
      {children}
    </ChatDialogContext.Provider>
  );
}

/**
 * 读取/更新悬浮位置。没有 Provider 时（独立组件测试）退回组件本地状态，
 * 并且始终调用同一组 hook，保持调用顺序稳定。
 */
// Provider 与 hook 同文件，开发期 fast refresh 不适用于该模块。
// eslint-disable-next-line react-refresh/only-export-components
export function useChatDialogPosition(): ChatDialogContextValue {
  const shared = useContext(ChatDialogContext);
  const [localPosition, setLocalPosition] = useState<ChatPosition | null>(null);
  if (shared) return shared;
  return { position: localPosition, setPosition: setLocalPosition };
}
