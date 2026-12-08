import { afterEach, describe, expect, it } from "vitest";
import {
  applySelectionOffsets,
  captureSelectionOffsets,
} from "../src/features/workspace/readingSelection";

const TEXT = "Hello brave worldSecond line here";

function makeContainer(html?: string): HTMLElement {
  const container = document.createElement("article");
  container.innerHTML =
    html ?? "<p>Hello <strong>brave</strong> world</p><p>Second <em>line</em> here</p>";
  document.body.appendChild(container);
  return container;
}

function textNodes(container: HTMLElement): Text[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push(node as Text);
  }
  return nodes;
}

function pointAt(container: HTMLElement, offset: number): [Node, number] {
  let remaining = offset;
  for (const node of textNodes(container)) {
    if (remaining <= node.data.length) return [node, remaining];
    remaining -= node.data.length;
  }
  throw new Error(`offset ${offset} out of range`);
}

function selectRange(anchor: [Node, number], focus: [Node, number]): void {
  const selection = window.getSelection();
  if (!selection) throw new Error("no selection");
  selection.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
}

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

describe("captureSelectionOffsets", () => {
  it("跨文本节点捕获 UTF-16 绝对偏移", () => {
    const container = makeContainer();
    expect(container.textContent).toBe(TEXT);
    const [, , , secondParagraph] = textNodes(container);

    selectRange([textNodes(container)[0], 3], [secondParagraph, 3]);

    expect(captureSelectionOffsets(container, window.getSelection())).toEqual({
      anchor: 3,
      focus: 20,
    });
  });

  it("反向选区保留 anchor/focus 方向", () => {
    const container = makeContainer();
    const nodes = textNodes(container);

    selectRange([nodes[3], 3], [nodes[0], 3]);

    expect(captureSelectionOffsets(container, window.getSelection())).toEqual({
      anchor: 20,
      focus: 3,
    });
  });

  it("容器整体选区的元素端点映射为文本两端", () => {
    const container = makeContainer();
    const selection = window.getSelection();
    if (!selection) throw new Error("no selection");
    selection.selectAllChildren(container);

    expect(captureSelectionOffsets(container, selection)).toEqual({
      anchor: 0,
      focus: TEXT.length,
    });
  });

  it("折叠选区视为无选区", () => {
    const container = makeContainer();
    const nodes = textNodes(container);
    selectRange([nodes[0], 2], [nodes[0], 2]);

    expect(captureSelectionOffsets(container, window.getSelection())).toBeNull();
  });

  it("端点不在容器内的选区被拒绝", () => {
    const container = makeContainer();
    const outside = makeContainer("<p>outside</p>");
    const nodes = textNodes(container);
    const outsideNode = textNodes(outside)[0];

    selectRange([nodes[0], 2], [outsideNode, 2]);
    expect(captureSelectionOffsets(container, window.getSelection())).toBeNull();

    selectRange([outsideNode, 2], [outsideNode, 4]);
    expect(captureSelectionOffsets(container, window.getSelection())).toBeNull();
  });

  it("无选区时返回 null", () => {
    const container = makeContainer();
    expect(captureSelectionOffsets(container, null)).toBeNull();
    expect(captureSelectionOffsets(container, window.getSelection())).toBeNull();
  });

  it("查找高亮包裹不改变偏移", () => {
    const plain = makeContainer();
    const marked = makeContainer(
      "<p>Hello <strong>brave</strong> <mark>world</mark></p><p>Second <em>line</em> here</p>",
    );

    selectRange(pointAt(plain, 3), pointAt(plain, 20));
    const plainOffsets = captureSelectionOffsets(plain, window.getSelection());

    selectRange(pointAt(marked, 3), pointAt(marked, 20));
    const markedOffsets = captureSelectionOffsets(marked, window.getSelection());

    expect(markedOffsets).toEqual(plainOffsets);
    expect(markedOffsets).toEqual({ anchor: 3, focus: 20 });
  });
});

describe("applySelectionOffsets", () => {
  it("跨文本节点往返一致", () => {
    const container = makeContainer();

    expect(applySelectionOffsets(container, { anchor: 3, focus: 20 })).toBe(true);

    const selection = window.getSelection();
    expect(selection?.toString()).toBe(TEXT.slice(3, 20));
    expect(captureSelectionOffsets(container, selection)).toEqual({
      anchor: 3,
      focus: 20,
    });
  });

  it("反向选区往返保留方向", () => {
    const container = makeContainer();

    expect(applySelectionOffsets(container, { anchor: 20, focus: 3 })).toBe(true);

    const selection = window.getSelection();
    expect(selection?.toString()).toBe(TEXT.slice(3, 20));
    expect(captureSelectionOffsets(container, selection)).toEqual({
      anchor: 20,
      focus: 3,
    });
  });

  it("越界偏移被安全丢弃且不改变当前选区", () => {
    const container = makeContainer();
    applySelectionOffsets(container, { anchor: 0, focus: 4 });
    const before = window.getSelection()?.toString();

    expect(
      applySelectionOffsets(container, { anchor: 0, focus: TEXT.length + 1 }),
    ).toBe(false);
    expect(window.getSelection()?.toString()).toBe(before);
    expect(applySelectionOffsets(container, { anchor: -1, focus: 4 })).toBe(false);
  });

  it("折叠与空容器偏移被丢弃", () => {
    const container = makeContainer();
    expect(applySelectionOffsets(container, { anchor: 5, focus: 5 })).toBe(false);

    const empty = makeContainer("<p></p>");
    expect(applySelectionOffsets(empty, { anchor: 0, focus: 1 })).toBe(false);
  });

  it("末尾偏移映射到最后一个文本节点末端", () => {
    const container = makeContainer();

    expect(applySelectionOffsets(container, { anchor: 30, focus: TEXT.length })).toBe(
      true,
    );
    expect(window.getSelection()?.toString()).toBe(TEXT.slice(30));
  });

  it("HTML 结构变化后按同一偏移仍落在相同文本", () => {
    const before = makeContainer();
    const after = makeContainer(
      '<p>Hello <strong>brave</strong> <mark>world</mark></p><p>Second <em>line</em> <a href="#">here</a></p>',
    );

    expect(applySelectionOffsets(before, { anchor: 3, focus: 30 })).toBe(true);
    const expected = window.getSelection()?.toString();
    window.getSelection()?.removeAllRanges();

    expect(applySelectionOffsets(after, { anchor: 3, focus: 30 })).toBe(true);
    expect(window.getSelection()?.toString()).toBe(expected);
  });
});
