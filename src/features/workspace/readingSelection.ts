// 只读正文容器内文字选区的偏移编解码(workspace-persistence 设计 D3)。
// 选区以容器 textContent 的 UTF-16 绝对偏移记录 anchor/focus;相比 CSS 选择器
// 路径,文本偏移不受查找高亮 <mark> 包裹、图片异步替换等 DOM 结构变化影响。
// 捕获只接受非折叠且两端点都落在容器内的选区;还原时偏移越界或无法映射到文本
// 节点即放弃,绝不落到无关文字上;还原不聚焦容器、不抢焦点。

import type { ReadingSelection } from "./readingSession";

function isInside(container: Node, node: Node): boolean {
  return node === container || container.contains(node);
}

/** (node, offset) 边界点相对容器文本起点的 UTF-16 偏移;越界返回 null。 */
function offsetAt(container: HTMLElement, node: Node, offset: number): number | null {
  if (!isInside(container, node)) return null;
  const range = container.ownerDocument.createRange();
  range.selectNodeContents(container);
  try {
    range.setEnd(node, offset);
  } catch {
    return null;
  }
  return range.toString().length;
}

/** 容器内第 `offset` 个 UTF-16 字符之前的文本位置;不存在返回 null。 */
function positionAt(container: HTMLElement, offset: number): [Node, number] | null {
  const walker = container.ownerDocument.createTreeWalker(
    container,
    NodeFilter.SHOW_TEXT,
  );
  let remaining = offset;
  let last: Text | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (remaining <= text.data.length) return [text, remaining];
    remaining -= text.data.length;
    last = text;
  }
  if (last && remaining === 0) return [last, last.data.length];
  return null;
}

/**
 * 捕获选区偏移;折叠、端点不在容器内或无法映射时返回 null。
 * 方向跟随原选区:反向选择的 anchor 大于 focus。
 */
export function captureSelectionOffsets(
  container: HTMLElement,
  selection: Selection | null,
): ReadingSelection | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  if (!anchorNode || !focusNode) return null;
  if (!isInside(container, anchorNode) || !isInside(container, focusNode)) {
    return null;
  }
  const anchor = offsetAt(container, anchorNode, anchorOffset);
  const focus = offsetAt(container, focusNode, focusOffset);
  if (anchor === null || focus === null || anchor === focus) return null;
  return { anchor, focus };
}

/**
 * 按偏移重建选区;越界、折叠或映射失败时放弃并返回 false。
 * 不调用 focus(),选区由既有 ::selection 样式呈现。
 */
export function applySelectionOffsets(
  container: HTMLElement,
  offsets: ReadingSelection,
): boolean {
  if (offsets.anchor === offsets.focus) return false;
  const length = container.textContent?.length ?? 0;
  if (offsets.anchor > length || offsets.focus > length) return false;
  const selection = container.ownerDocument.getSelection();
  if (!selection) return false;
  const anchor = positionAt(container, offsets.anchor);
  const focus = positionAt(container, offsets.focus);
  if (!anchor || !focus) return false;
  try {
    selection.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
  } catch {
    return false;
  }
  return true;
}
