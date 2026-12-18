/** 目录树虚拟列表与 CSS token 共享的布局几何来源。 */
export const TREE_ROW_HEIGHT = 28;
export const TREE_INDENT_BASE = 10;
export const TREE_INDENT_STEP = 16;

export const TREE_LAYOUT_TOKENS = {
  rowHeight: "--tree-row-height",
  indentBase: "--tree-indent-base",
  indentStep: "--tree-indent-step",
} as const;
