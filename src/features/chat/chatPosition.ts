// 文档问答悬浮对话框的位置与尺寸约束：默认尺寸固定，随视口收缩并按边距
// 限制在可见范围内（设计 D3）。纯函数便于拖拽、窗口缩放与测试共用。

export interface ChatPosition {
  left: number;
  top: number;
}

export const CHAT_DIALOG_WIDTH = 380;
export const CHAT_DIALOG_HEIGHT = 480;
/** 对话框与窗口边缘的最小间距，同时用于默认停靠。 */
export const CHAT_DIALOG_MARGIN = 16;

/** 固定默认尺寸，窗口过小时按两侧边距收缩。 */
export function chatDialogSize(
  viewportWidth: number,
  viewportHeight: number,
): { width: number; height: number } {
  return {
    width: Math.max(
      0,
      Math.min(CHAT_DIALOG_WIDTH, viewportWidth - CHAT_DIALOG_MARGIN * 2),
    ),
    height: Math.max(
      0,
      Math.min(CHAT_DIALOG_HEIGHT, viewportHeight - CHAT_DIALOG_MARGIN * 2),
    ),
  };
}

/** 把 left/top 限制在窗口可视范围内；边距之外的位置会被收回。 */
export function clampChatPosition(
  left: number,
  top: number,
  viewportWidth: number,
  viewportHeight: number,
): ChatPosition {
  const { width, height } = chatDialogSize(viewportWidth, viewportHeight);
  const maxLeft = Math.max(
    CHAT_DIALOG_MARGIN,
    viewportWidth - width - CHAT_DIALOG_MARGIN,
  );
  const maxTop = Math.max(
    CHAT_DIALOG_MARGIN,
    viewportHeight - height - CHAT_DIALOG_MARGIN,
  );
  return {
    left: Math.min(Math.max(CHAT_DIALOG_MARGIN, Math.round(left)), maxLeft),
    top: Math.min(Math.max(CHAT_DIALOG_MARGIN, Math.round(top)), maxTop),
  };
}
