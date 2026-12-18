import type { ComponentProps } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentContent } from "../src/types/ipc";
import { dismissToast } from "../src/lib/toast";

vi.mock("../src/api/commands", () => ({
  readImage: vi.fn(),
  aiConfigGet: vi.fn(),
  aiEndpointGet: vi.fn(),
  aiChatAsk: vi.fn(),
  aiCatalogRefresh: vi.fn(),
  renderMarkdownInline: vi.fn(),
  translationLookup: vi.fn(),
  translationTranslate: vi.fn(),
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="editor-host" />,
}));

import * as commands from "../src/api/commands";
import { DocumentView } from "../src/components/DocumentView";
import { ToastHost } from "../src/components/ToastHost";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

const DOC: DocumentContent = {
  path: "/ws/doc.md",
  relativePath: "doc.md",
  content: "# hi\n正文约束。",
  hash: "hash-1",
  eol: "lf",
  hadBom: false,
  sizeBytes: 16,
  modifiedAt: 0,
  kind: "markdown",
  remoteSignature: null,
};

const DOC_TWO: DocumentContent = {
  ...DOC,
  path: "/ws/doc2.md",
  relativePath: "doc2.md",
  content: "# second\n另一份文档。",
  hash: "hash-2",
};

const YAML_DOC: DocumentContent = {
  ...DOC,
  path: "/ws/config.yaml",
  relativePath: "config.yaml",
  content: "name: osmr",
  hash: "hash-yaml",
  kind: "yaml",
};

const READY_CONFIG = {
  providerId: "sample",
  modelId: "model",
  configuredProviders: ["sample"],
};

const READY_ENDPOINT = {
  providerId: "sample",
  providerName: "Sample",
  modelId: "model",
  endpoint: "https://example.com/v1/",
  confirmed: true,
};

const noop = () => {};

type Props = ComponentProps<typeof DocumentView>;

function baseProps(overrides: Partial<Props> = {}): Props {
  return {
    document: DOC,
    mode: "readonly",
    html: "<h1>hi</h1><p>正文约束。</p>",
    editorText: DOC.content,
    isDirty: false,
    isSaving: false,
    conflict: null,
    previewDegraded: false,
    findQuery: "",
    findActiveIndex: -1,
    onFindResults: noop,
    onEdit: noop,
    onExitEdit: noop,
    onSave: noop,
    onEditorChange: noop,
    onReloadConflict: noop,
    onDismissConflict: noop,
    onOpenExternal: noop,
    ...overrides,
  };
}

function viewElement(overrides: Partial<Props> = {}) {
  return (
    <ReadingWidthProvider>
      <ToastHost />
      <DocumentView {...baseProps(overrides)} />
    </ReadingWidthProvider>
  );
}

function renderView(overrides: Partial<Props> = {}) {
  return render(viewElement(overrides));
}

function mockReady() {
  vi.mocked(commands.aiConfigGet).mockResolvedValue(READY_CONFIG);
  vi.mocked(commands.aiEndpointGet).mockResolvedValue(READY_ENDPOINT);
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function settleReady() {
  await waitFor(() => expect(commands.aiEndpointGet).toHaveBeenCalled());
  await flushMicrotasks();
}

function selectText(node: Node) {
  const selection = window.getSelection();
  if (!selection) throw new Error("no selection");
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
}

function docArticle(name: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    `article[aria-label="文档内容：${name}"]`,
  );
  if (!node) throw new Error(`document article not found: ${name}`);
  return node;
}

function chatView(): HTMLElement {
  return screen.getByTestId("ai-chat-view");
}

beforeEach(() => {
  vi.clearAllMocks();
  dismissToast();
  window.getSelection()?.removeAllRanges();
  vi.mocked(commands.aiChatAsk).mockResolvedValue({
    text: "回答",
    truncated: false,
  });
  vi.mocked(commands.renderMarkdownInline).mockResolvedValue({
    html: "<p>回答</p>",
  });
});

describe("document AI chat entry", () => {
  it("switches the reading sheet into an in-place chat view from the title button", async () => {
    mockReady();
    renderView();
    await settleReady();

    expect(commands.aiChatAsk).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(chatView()).toHaveAttribute("hidden");
    const tabs = screen.getByRole("tablist", { name: "阅读视图" });
    expect(tabs).toBeInTheDocument();
    expect(tabs).toHaveAttribute("aria-orientation", "horizontal");
    expect(screen.getByRole("tab", { name: "原文" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "AI提问" })).toHaveAttribute(
      "aria-selected",
      "false",
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "AI提问" }));

    await waitFor(() => expect(chatView()).not.toHaveAttribute("hidden"));
    expect(screen.getByRole("tab", { name: "原文" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByRole("tab", { name: "AI提问" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(docArticle("doc.md")).toHaveAttribute("hidden");
    expect(
      within(chatView()).getByText("提问会将当前文档内容发送给所选模型服务商。"),
    ).toBeInTheDocument();
    expect(commands.aiChatAsk).not.toHaveBeenCalled();
    expect(commands.aiCatalogRefresh).not.toHaveBeenCalled();
  });

  it("guides configuration without requesting when model is not configured", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue({
      providerId: null,
      modelId: null,
      configuredProviders: [],
    });
    renderView();
    await waitFor(() => expect(commands.aiConfigGet).toHaveBeenCalled());
    await flushMicrotasks();

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "AI提问" }));
    expect(
      await screen.findByText("请先在设置中完成模型配置后再提问。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "AI提问" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(chatView()).toHaveAttribute("hidden");
    expect(commands.aiChatAsk).not.toHaveBeenCalled();
    expect(commands.aiEndpointGet).not.toHaveBeenCalled();
  });

  it("guides endpoint confirmation without sending when the endpoint is unconfirmed", async () => {
    mockReady();
    vi.mocked(commands.aiEndpointGet).mockResolvedValue({
      ...READY_ENDPOINT,
      confirmed: false,
    });
    renderView();
    await settleReady();

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "AI提问" }));
    expect(
      await screen.findByText("请先在设置中确认模型服务端点后再提问。"),
    ).toBeInTheDocument();
    expect(chatView()).toHaveAttribute("hidden");
    expect(commands.aiChatAsk).not.toHaveBeenCalled();
  });

  it("does not expose chat entries in YAML or editing mode and performs no readiness checks", async () => {
    mockReady();
    const { rerender } = renderView({ document: YAML_DOC, html: "" });
    await flushMicrotasks();

    expect(screen.queryByRole("tablist", { name: "阅读视图" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("ai-chat-view")).not.toBeInTheDocument();
    fireEvent.contextMenu(
      screen.getByRole("article", { name: "文档内容：config.yaml" }),
    );
    await screen.findByRole("menu");
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.queryByRole("menuitem", { name: "问 AI" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(commands.aiConfigGet).not.toHaveBeenCalled();

    rerender(viewElement({ mode: "editing" }));
    await flushMicrotasks();
    expect(screen.queryByRole("tablist", { name: "阅读视图" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("ai-chat-view")).not.toBeInTheDocument();
    fireEvent.contextMenu(screen.getByTestId("editor-host"));
    await screen.findByRole("menu");
    expect(screen.getAllByRole("menuitem")).toHaveLength(4);
    expect(screen.queryByRole("menuitem", { name: "问 AI" })).not.toBeInTheDocument();
    expect(commands.aiConfigGet).not.toHaveBeenCalled();
  });

  it("keeps the reading menu at two items when the model is not ready", async () => {
    vi.mocked(commands.aiConfigGet).mockResolvedValue({
      providerId: null,
      modelId: null,
      configuredProviders: [],
    });
    renderView();
    await waitFor(() => expect(commands.aiConfigGet).toHaveBeenCalled());
    await flushMicrotasks();

    fireEvent.contextMenu(screen.getByRole("article", { name: "文档内容：doc.md" }));
    await screen.findByRole("menu");
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.queryByRole("menuitem", { name: "问 AI" })).not.toBeInTheDocument();
  });

  it("enters the chat view from the context menu with the selection emphasized and renders answer HTML", async () => {
    mockReady();
    renderView();
    await settleReady();
    const article = screen.getByRole("article", {
      name: "文档内容：doc.md",
    });

    fireEvent.contextMenu(article);
    await screen.findByRole("menu");
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    expect(screen.getByRole("menuitem", { name: "问 AI" })).toHaveAttribute(
      "data-disabled",
    );
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    selectText(article.querySelector("h1") as HTMLElement);
    fireEvent.contextMenu(article);
    const askItem = await screen.findByRole("menuitem", { name: "问 AI" });
    expect(askItem).not.toHaveAttribute("data-disabled");
    fireEvent.click(askItem);

    expect(chatView()).not.toHaveAttribute("hidden");
    expect(within(chatView()).getByText("本轮重点：")).toBeInTheDocument();
    expect(within(chatView()).getByText("hi")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(within(chatView()).getByLabelText("输入问题"), "这是什么意思？");
    await user.click(within(chatView()).getByRole("button", { name: "发送" }));
    await waitFor(() =>
      expect(commands.aiChatAsk).toHaveBeenCalledWith({
        question: "这是什么意思？",
        context: DOC.content,
        selection: "hi",
        history: [],
      }),
    );
    expect(await within(chatView()).findByText("回答")).toBeInTheDocument();
    expect(
      chatView().querySelector('[data-slot="ai-chat-answer"] p'),
    ).not.toBeNull();
    expect(
      JSON.stringify(vi.mocked(commands.aiChatAsk).mock.calls[0][0]),
    ).not.toContain("doc.md");
  });

  it("keeps answer links on the controlled external opener", async () => {
    mockReady();
    vi.mocked(commands.renderMarkdownInline).mockResolvedValueOnce({
      html: '<p><a href="https://example.com/doc">参考</a></p>',
    });
    const onOpenExternal = vi.fn();
    renderView({ onOpenExternal });
    await settleReady();

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "AI提问" }));
    await waitFor(() => expect(chatView()).not.toHaveAttribute("hidden"));
    await user.type(within(chatView()).getByLabelText("输入问题"), "链接");
    await user.click(within(chatView()).getByRole("button", { name: "发送" }));
    const link = await within(chatView()).findByRole("link", { name: "参考" });
    await user.click(link);
    expect(onOpenExternal).toHaveBeenCalledWith("https://example.com/doc");
  });

  it("toggles between original and chat view, preserves reading position and resets per document", async () => {
    mockReady();
    const { rerender } = renderView();
    await settleReady();
    const article = docArticle("doc.md");
    article.scrollTop = 180;

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "AI提问" }));
    await waitFor(() => expect(chatView()).not.toHaveAttribute("hidden"));
    expect(article).toHaveAttribute("hidden");
    expect(screen.getByRole("tab", { name: "AI提问" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.type(within(chatView()).getByLabelText("输入问题"), "第一问");
    await user.click(within(chatView()).getByRole("button", { name: "发送" }));
    expect(await within(chatView()).findByText("回答")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "原文" }));
    expect(article).not.toHaveAttribute("hidden");
    expect(chatView()).toHaveAttribute("hidden");
    expect(article.scrollTop).toBe(180);
    expect(screen.getByRole("tab", { name: "原文" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(screen.getByRole("tab", { name: "AI提问" }));
    await waitFor(() => expect(chatView()).not.toHaveAttribute("hidden"));
    expect(within(chatView()).getByText("回答")).toBeInTheDocument();
    expect(within(chatView()).getByText("第一问")).toBeInTheDocument();

    rerender(
      viewElement({
        document: DOC_TWO,
        html: "<h1>second</h1>",
        editorText: DOC_TWO.content,
      }),
    );
    // 切换文档后回到原文，不自动显示问答视图；书签仍在但选中原文。
    const nextArticle = docArticle("doc2.md");
    expect(nextArticle).not.toHaveAttribute("hidden");
    expect(chatView()).toHaveAttribute("hidden");
    const tabs = screen.getByRole("tablist", { name: "阅读视图" });
    expect(tabs).toBeInTheDocument();
    expect(tabs).toHaveAttribute("aria-orientation", "horizontal");
    expect(screen.getByRole("tab", { name: "原文" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "AI提问" })).toHaveAttribute(
      "aria-selected",
      "false",
    );

    await user.click(screen.getByRole("tab", { name: "AI提问" }));
    await waitFor(() => expect(chatView()).not.toHaveAttribute("hidden"));
    expect(within(chatView()).queryByText("回答")).not.toBeInTheDocument();
    expect(
      within(chatView()).getByText("就当前文档提问，可连续追问。"),
    ).toBeInTheDocument();
  });
});
