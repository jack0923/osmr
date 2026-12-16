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
  translationLookup: vi.fn(),
  translationTranslate: vi.fn(),
}));

vi.mock("../src/components/MarkdownEditor", () => ({
  MarkdownEditor: () => <div data-testid="editor-host" />,
}));

import * as commands from "../src/api/commands";
import { DocumentView } from "../src/components/DocumentView";
import { AiChatDialog } from "../src/components/AiChatDialog";
import { ToastHost } from "../src/components/ToastHost";
import { ChatDialogProvider } from "../src/features/chat/ChatDialogContext";
import { ReadingWidthProvider } from "../src/features/settings/useReadingWidth";

// 避免未使用告警：确认组件已通过 DocumentView 渲染。
void AiChatDialog;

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
    <ChatDialogProvider>
      <ReadingWidthProvider>
        <ToastHost />
        <DocumentView {...baseProps(overrides)} />
      </ReadingWidthProvider>
    </ChatDialogProvider>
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

beforeEach(() => {
  vi.clearAllMocks();
  dismissToast();
  window.getSelection()?.removeAllRanges();
  vi.mocked(commands.aiChatAsk).mockResolvedValue({
    text: "回答",
    truncated: false,
  });
});

describe("document AI chat entry", () => {
  it("opens the floating dialog from the title button only after readiness check", async () => {
    mockReady();
    renderView();
    await settleReady();

    expect(commands.aiChatAsk).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "问文档" }));
    const dialog = await screen.findByRole("dialog", { name: "文档问答" });
    expect(dialog).toBeInTheDocument();
    expect(
      within(dialog).getByText("提问会将当前文档内容发送给所选模型服务商。"),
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
    await user.click(screen.getByRole("button", { name: "问文档" }));
    expect(
      await screen.findByText("请先在设置中完成模型配置后再提问。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
    await user.click(screen.getByRole("button", { name: "问文档" }));
    expect(
      await screen.findByText("请先在设置中确认模型服务端点后再提问。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(commands.aiChatAsk).not.toHaveBeenCalled();
  });

  it("does not expose chat entries in YAML or editing mode and performs no readiness checks", async () => {
    mockReady();
    const { rerender } = renderView({ document: YAML_DOC, html: "" });
    await flushMicrotasks();

    expect(screen.queryByRole("button", { name: "问文档" })).not.toBeInTheDocument();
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
    expect(screen.queryByRole("button", { name: "问文档" })).not.toBeInTheDocument();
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

  it("opens the dialog from the context menu with the selection emphasized", async () => {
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

    const dialog = await screen.findByRole("dialog", { name: "文档问答" });
    expect(within(dialog).getByText("本轮重点：")).toBeInTheDocument();
    expect(within(dialog).getByText("hi")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(within(dialog).getByLabelText("输入问题"), "这是什么意思？");
    await user.click(within(dialog).getByRole("button", { name: "发送" }));
    await waitFor(() =>
      expect(commands.aiChatAsk).toHaveBeenCalledWith({
        question: "这是什么意思？",
        context: DOC.content,
        selection: "hi",
        history: [],
      }),
    );
    expect(await within(dialog).findByText("回答")).toBeInTheDocument();
    expect(
      JSON.stringify(vi.mocked(commands.aiChatAsk).mock.calls[0][0]),
    ).not.toContain("doc.md");
  });

  it("keeps dialog position across documents while resetting the conversation", async () => {
    mockReady();
    vi.mocked(commands.aiChatAsk).mockResolvedValueOnce({
      text: "第一份文档的回答",
      truncated: false,
    });
    const { rerender } = renderView();
    await settleReady();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "问文档" }));
    const dialog = await screen.findByRole("dialog", { name: "文档问答" });
    await user.type(within(dialog).getByLabelText("输入问题"), "第一问");
    await user.click(within(dialog).getByRole("button", { name: "发送" }));
    expect(await within(dialog).findByText("第一份文档的回答")).toBeInTheDocument();

    const header = within(dialog)
      .getByText("文档问答")
      .closest("header") as HTMLElement;
    fireEvent.pointerDown(header, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(header, {
      pointerId: 1,
      clientX: 100,
      clientY: 50,
    });
    fireEvent.pointerUp(header, { pointerId: 1 });
    const left = dialog.style.left;
    const top = dialog.style.top;
    expect(left).toBe("116px");
    expect(top).toBe("66px");

    rerender(
      viewElement({
        document: DOC_TWO,
        html: "<h1>second</h1>",
        editorText: DOC_TWO.content,
      }),
    );

    const nextDialog = await screen.findByRole("dialog", { name: "文档问答" });
    expect(within(nextDialog).queryByText("第一份文档的回答")).not.toBeInTheDocument();
    expect(
      within(nextDialog).getByText("就当前文档提问，可连续追问。"),
    ).toBeInTheDocument();
    expect(nextDialog.style.left).toBe(left);
    expect(nextDialog.style.top).toBe(top);
    // 悬浮层存在时正文仍在原位置可访问，不进入文档布局流。
    expect(
      screen.getByRole("article", { name: "文档内容：doc2.md" }),
    ).toBeInTheDocument();
  });
});
