import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  Badge,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
import { readImage } from "../api/commands";
import { useDocumentChat } from "../features/chat/useDocumentChat";
import { readinessGuidance, useAiReadiness } from "../features/chat/useAiReadiness";
import type { ConflictInfo, DocumentMode } from "../features/document/useDocument";
import type { ReadingWidth } from "../features/settings/readingWidth";
import { useReadingWidth } from "../features/settings/useReadingWidth";
import { useDocumentTranslation } from "../features/translation/useDocumentTranslation";
import {
  applySelectionOffsets,
  captureSelectionOffsets,
} from "../features/workspace/readingSelection";
import type {
  ReadingDocumentSnapshot,
  ReadingPosition,
} from "../features/workspace/readingSession";
import { copyText } from "../lib/clipboard";
import {
  MAX_STATIC_HIGHLIGHTS,
  collectTextNodeMatches,
  type TextNodeMatch,
} from "../lib/find";
import { ImageCache } from "../lib/images";
import { findSpecCheckTarget, type SpecCheckHighlight } from "../lib/specCheckHighlight";
import { notify } from "../lib/toast";
import type { DocumentContent } from "../types/ipc";
import { AiChatDialog } from "./AiChatDialog";
import { ConflictDialog } from "./ConflictDialog";
import { MarkdownEditor, type EditorActions } from "./MarkdownEditor";
import { ModeBadge } from "./ModeBadge";
import { ReadingWidthControl } from "./ReadingWidthControl";
import { TranslationControl } from "./TranslationControl";
import { YamlView } from "./YamlView";

interface DocumentViewProps {
  document: DocumentContent;
  mode: DocumentMode;
  html: string;
  editorText: string;
  isDirty: boolean;
  isSaving: boolean;
  conflict: ConflictInfo | null;
  previewDegraded: boolean;
  findQuery: string;
  findActiveIndex: number;
  checkHighlight?: SpecCheckHighlight | null;
  onFindResults: (matchCount: number, highlightedCount: number) => void;
  /** 远程工作区只读,不传该回调即隐藏编辑入口。 */
  onEdit?: () => void;
  onExitEdit: () => void;
  onSave: () => void;
  onEditorChange: (text: string) => void;
  onReloadConflict: () => void;
  onDismissConflict: () => void;
  onOpenExternal: (url: string) => void;
  /** 待还原的阅读现场;按对象身份只应用一次。 */
  restore?: ReadingDocumentSnapshot | null;
  /** 只读正文现场(滚动/选区,已防抖上报);编辑模式下不触发。 */
  onReadingProgress?: (position: ReadingPosition) => void;
  /** 切换工作区前的同步捕获入口;只读阅读态之外返回 null。 */
  captureRef?: { current: (() => ReadingPosition | null) | null };
}

/** 阅读现场上报的尾部防抖窗口(设计 D2)。 */
const READING_CAPTURE_DEBOUNCE_MS = 400;

/** 恢复后图片加载锚定期的上限(设计 D5)。 */
const READING_ANCHOR_TIMEOUT_MS = 2000;

/** 宽度切换前后的阅读锚点:首块元素与它相对滚动容器顶边的偏移。 */
interface WidthAnchor {
  element: Element;
  offset: number;
}

function fileNameOf(relativePath: string): string {
  const parts = relativePath.split("/");
  return parts[parts.length - 1] ?? relativePath;
}

function clearFindMarks(marks: HTMLElement[]): void {
  if (marks.length === 0) return;
  const parents = new Set<Node>();
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    parents.add(parent);
    parent.replaceChild(document.createTextNode(mark.textContent ?? ""), mark);
  }
  for (const parent of parents) parent.normalize();
  marks.length = 0;
}

/**
 * Wrap matches in `<mark>` elements. Only the first 5,000 matches are
 * highlighted statically, but the active match is always highlighted even
 * beyond the cap (FR-025).
 */
function applyFindHighlights(
  matches: TextNodeMatch[],
  activeIndex: number,
  marks: HTMLElement[],
): void {
  const grouped = new Map<Text, TextNodeMatch[]>();
  for (const match of matches) {
    const list = grouped.get(match.node);
    if (list) list.push(match);
    else grouped.set(match.node, [match]);
  }

  for (const [node, nodeMatches] of grouped) {
    const shouldTouch = nodeMatches.some(
      (match) => match.index < MAX_STATIC_HIGHLIGHTS || match.index === activeIndex,
    );
    if (!shouldTouch) continue;

    const text = node.data;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of nodeMatches) {
      if (match.index >= MAX_STATIC_HIGHLIGHTS && match.index !== activeIndex) {
        continue;
      }
      if (match.start > cursor) {
        fragment.appendChild(document.createTextNode(text.slice(cursor, match.start)));
      }
      const mark = document.createElement("mark");
      mark.className =
        match.index === activeIndex
          ? "find-highlight find-highlight-active"
          : "find-highlight";
      mark.dataset.findIndex = String(match.index);
      mark.textContent = text.slice(match.start, match.end);
      fragment.appendChild(mark);
      marks.push(mark);
      cursor = match.end;
    }
    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }
    node.parentNode?.replaceChild(fragment, node);
  }
}

interface ReadingMenuContentProps {
  canCopy: boolean;
  onCopy: () => void;
  onSelectAll: () => void;
  onClosed: () => void;
  /** 传入时显示「问 AI」；未配置或非 Markdown 只读态不传。 */
  onAskAi?: () => void;
  canAskAi?: boolean;
}

/** 阅读态右键菜单:只读态为"复制 / 全选"，Markdown 且模型就绪时追加"问 AI"。 */
function ReadingMenuContent({
  canCopy,
  onCopy,
  onSelectAll,
  onClosed,
  onAskAi,
  canAskAi = false,
}: ReadingMenuContentProps) {
  return (
    <ContextMenuContent
      onCloseAutoFocus={(event) => {
        // 焦点回到阅读区,不丢给 body。
        event.preventDefault();
        onClosed();
      }}
    >
      <ContextMenuItem disabled={!canCopy} onSelect={onCopy}>
        复制
      </ContextMenuItem>
      <ContextMenuItem onSelect={onSelectAll}>
        全选
      </ContextMenuItem>
      {onAskAi ? (
        <ContextMenuItem
          disabled={!canAskAi}
          onSelect={onAskAi}
        >
          问 AI
        </ContextMenuItem>
      ) : null}
    </ContextMenuContent>
  );
}

/** Read-only rendering / editing split view for the current document. */
export function DocumentView({
  document: doc,
  mode,
  html,
  editorText,
  isDirty,
  isSaving,
  conflict,
  previewDegraded,
  findQuery,
  findActiveIndex,
  checkHighlight = null,
  onFindResults,
  onEdit,
  onExitEdit,
  onSave,
  onEditorChange,
  onReloadConflict,
  onDismissConflict,
  onOpenExternal,
  restore = null,
  onReadingProgress,
  captureRef,
}: DocumentViewProps) {
  const readonlyRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const marksRef = useRef<HTMLElement[]>([]);
  const imageCache = useMemo(() => new ImageCache(readImage), []);
  const previousSavingRef = useRef(false);
  const [showSaved, setShowSaved] = useState(false);
  const [readingSelection, setReadingSelection] = useState("");
  const [editorHasSelection, setEditorHasSelection] = useState(false);
  const [chatPane, setChatPane] = useState<"original" | "chat">("original");
  const editorActionsRef = useRef<EditorActions | null>(null);
  const { width: readingWidth, setWidth: setReadingWidth } = useReadingWidth();
  const widthAnchorRef = useRef<WidthAnchor | null>(null);
  // 翻译仅依赖只读正文容器;文档身份或模式变化时 hook 内部丢弃会话。
  const translation = useDocumentTranslation({
    containerRef: readonlyRef,
    document: doc,
    mode,
    html,
  });
  // 文档问答仅面向 Markdown 只读态；YAML 与编辑模式不出现入口也不做就绪检查。
  const chatEligible = mode === "readonly" && doc.kind === "markdown";
  const { ready: aiReady, check: checkAiReadiness } = useAiReadiness(chatEligible);
  const chat = useDocumentChat({
    documentId: chatEligible ? `${doc.path}|${doc.hash}` : null,
    content: doc.content,
  });
  const [chatSelection, setChatSelection] = useState<string | null>(null);

  // 切换文档时回到原文，渲染阶段同步调整避免闪一帧。
  const [activeDocumentPath, setActiveDocumentPath] = useState(doc.path);
  if (activeDocumentPath !== doc.path) {
    setActiveDocumentPath(doc.path);
    setChatPane("original");
    setChatSelection(null);
  }

  // 现场上报与还原共用最新回调,避免重订阅监听。
  const onReadingProgressRef = useRef(onReadingProgress);
  onReadingProgressRef.current = onReadingProgress;
  // 已应用的现场(按对象身份只应用一次)与尚未应用的现场;
  // 后者非空时暂停一切自动写入,防止恢复前的 0 位置回写覆盖快照(设计 D4)。
  const appliedRestoreRef = useRef<ReadingDocumentSnapshot | null>(null);
  const pendingRestoreRef = useRef<ReadingDocumentSnapshot | null>(null);
  pendingRestoreRef.current =
    restore && appliedRestoreRef.current !== restore ? restore : null;
  const anchorStopRef = useRef<(() => void) | null>(null);
  /** 进入问答视图前的原文滚动现场；切回原文时恢复。 */
  const chatReturnRef = useRef<{
    docPath: string;
    scrollTop: number;
    element: Element | null;
    offset: number;
  } | null>(null);

  const handleCopyPath = async () => {
    const copied = await copyText(doc.relativePath);
    notify({
      kind: copied ? "success" : "danger",
      message: copied ? "已复制" : "复制失败",
    });
  };

  const handleReadingMenuOpenChange = (open: boolean) => {
    if (!open) return;
    setReadingSelection(window.getSelection()?.toString() ?? "");
    // 打开菜单时刷新本地就绪状态（只读本地配置，不联网）。
    if (chatEligible) void checkAiReadiness();
  };

  /** 记录原文当前滚动现场，供切回原文时恢复。 */
  const captureReturnAnchor = () => {
    const container = readonlyRef.current;
    if (!container) return;
    const containerTop = container.getBoundingClientRect().top;
    const element =
      Array.from(container.children).find(
        (child) => child.getBoundingClientRect().bottom > containerTop,
      ) ?? null;
    chatReturnRef.current = {
      docPath: doc.path,
      scrollTop: container.scrollTop,
      element,
      offset: element ? element.getBoundingClientRect().top - containerTop : 0,
    };
  };

  /** 切换到互斥的问答视图，并保留原文阅读位置。 */
  const enterChat = () => {
    if (chatPane === "chat") return;
    captureReturnAnchor();
    setChatPane("chat");
  };

  /** 书签「AI提问」：就绪则进入问答视图，未就绪给出引导提示且不发起请求。 */
  const handleOpenChat = async () => {
    const state = await checkAiReadiness();
    if (state === "ready") {
      setChatSelection(null);
      enterChat();
      return;
    }
    notify({ kind: "danger", message: readinessGuidance(state) });
  };

  /** 阅读区右键「问 AI」：沿用在菜单打开时捕获的选中段作为本轮重点。 */
  const handleAskAi = () => {
    const selection = readingSelection.trim();
    if (!selection) return;
    setChatSelection(selection);
    enterChat();
  };

  // 离开 Markdown 只读态（进入编辑或切到 YAML）时回到原文。
  useEffect(() => {
    if (chatEligible) return;
    setChatPane("original");
    setChatSelection(null);
  }, [chatEligible]);

  // 切换文档时刷新就绪状态（视图状态已在渲染阶段同步重置）。
  useEffect(() => {
    if (chatEligible) void checkAiReadiness();
  }, [doc.path, chatEligible, checkAiReadiness]);

  // 切回原文时在同一布局帧恢复离开前的滚动位置与首块锚点，避免跳变。
  useLayoutEffect(() => {
    if (chatPane !== "original") return;
    const pending = chatReturnRef.current;
    if (!pending) return;
    chatReturnRef.current = null;
    if (pending.docPath !== doc.path) return;
    const container = readonlyRef.current;
    if (!container) return;
    container.scrollTop = pending.scrollTop;
    if (pending.element && pending.element.isConnected) {
      const containerTop = container.getBoundingClientRect().top;
      const delta =
        pending.element.getBoundingClientRect().top -
        containerTop -
        pending.offset;
      if (delta !== 0) container.scrollTop += delta;
    }
  }, [chatPane, doc.path]);

  const handleCopySelection = async () => {
    if (!readingSelection) return;
    const copied = await copyText(readingSelection);
    notify({
      kind: copied ? "success" : "danger",
      message: copied ? "已复制" : "复制失败",
    });
  };

  const handleSelectAllReading = () => {
    const container = readonlyRef.current;
    const selection = window.getSelection();
    if (!container || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(container);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const handleEditorMenuOpenChange = (open: boolean) => {
    if (open) {
      setEditorHasSelection(editorActionsRef.current?.hasSelection() ?? false);
    }
  };

  const handleEditorClipboard = async (action: "copy" | "cut") => {
    const actions = editorActionsRef.current;
    if (!actions) return;
    const ok = await actions[action]();
    notify({
      kind: ok ? "success" : "danger",
      message: ok ? (action === "copy" ? "已复制" : "已剪切") : "操作失败",
    });
  };

  // Brief confirmation after a successful explicit save (FR-013).
  useEffect(() => {
    const wasSaving = previousSavingRef.current;
    previousSavingRef.current = isSaving;
    if (isSaving || isDirty || conflict) {
      setShowSaved(false);
      return;
    }
    if (!wasSaving) return;
    setShowSaved(true);
    const timer = setTimeout(() => setShowSaved(false), 2500);
    return () => clearTimeout(timer);
  }, [isSaving, isDirty, conflict]);

  useEffect(() => () => imageCache.clear(), [imageCache]);

  // Switching documents: drop cached Blob URLs and stale highlights.
  useEffect(() => {
    imageCache.clear();
    clearFindMarks(marksRef.current);
  }, [imageCache, doc.path]);

  // Resolve local images for whichever view is currently visible.
  useEffect(() => {
    const container = mode === "readonly" ? readonlyRef.current : previewRef.current;
    if (!container) return;
    void imageCache.resolveImages(container, doc.path);
  }, [html, mode, doc.path, imageCache]);

  // Read-only find highlighting (FR-025, FR-028).
  useEffect(() => {
    if (mode !== "readonly") return;
    const container = readonlyRef.current;
    if (!container) return;
    clearFindMarks(marksRef.current);

    if (findQuery.trim().length === 0) {
      onFindResults(0, 0);
      return;
    }

    const matches = collectTextNodeMatches(container, findQuery);
    applyFindHighlights(matches, findActiveIndex, marksRef.current);
    onFindResults(matches.length, Math.min(matches.length, MAX_STATIC_HIGHLIGHTS));

    if (findActiveIndex >= 0) {
      const active = container.querySelector<HTMLElement>("mark.find-highlight-active");
      if (active && typeof active.scrollIntoView === "function") {
        active.scrollIntoView({ block: "center" });
      }
    }
  }, [html, doc.content, mode, findQuery, findActiveIndex, onFindResults]);

  // A new finding returns to the original view; later manual tab switches remain possible.
  useEffect(() => {
    if (checkHighlight) setChatPane("original");
  }, [checkHighlight]);

  // Finding highlights are scoped to the checked snapshot and the original reading view.
  useEffect(() => {
    if (
      mode !== "readonly" ||
      doc.kind !== "markdown" ||
      !checkHighlight ||
      checkHighlight.relativePath !== doc.relativePath
    ) return;
    if (chatPane !== "original") return;
    const container = readonlyRef.current;
    if (!container) return;
    const target = findSpecCheckTarget(container, doc.content, checkHighlight.anchor);
    if (!target) return;
    anchorStopRef.current?.();
    target.classList.add("spec-check-highlight", "find-highlight-active");
    target.scrollIntoView?.({ block: "center" });
    return () => target.classList.remove("spec-check-highlight", "find-highlight-active");
  }, [checkHighlight, doc.relativePath, doc.content, doc.kind, html, mode, chatPane]);

  // 现场还原(设计 D4/D5):布局完成后应用滚动与选区,先于任何自动上报;
  // 哈希一致才重建选区,偏移越界由编解码静默放弃,不聚焦、不抢焦点。
  useLayoutEffect(() => {
    if (mode !== "readonly") return;
    const container = readonlyRef.current;
    if (!container || !restore || appliedRestoreRef.current === restore) return;
    appliedRestoreRef.current = restore;
    pendingRestoreRef.current = null;

    const clampScrollTop = () =>
      Math.max(0, container.scrollHeight - container.clientHeight);
    const target = Math.min(
      Math.max(0, Math.round(restore.scrollTop)),
      clampScrollTop(),
    );
    container.scrollTop = target;
    if (restore.selection && restore.contentHash === doc.hash) {
      applySelectionOffsets(container, restore.selection);
    }

    // 本地图片异步解析后可能改变文档高度;锚定期内图片加载重复应用目标偏移,
    // 首次用户滚动输入或超时后停止,避免恢复位置被顶走。
    anchorStopRef.current?.();
    let anchorTimer: number | null = null;
    const reapply = () => {
      container.scrollTop = Math.min(target, clampScrollTop());
    };
    const onImageLoad = (event: Event) => {
      const image = event.target as Element | null;
      if (image?.tagName === "IMG") reapply();
    };
    const stopAnchoring = () => {
      container.removeEventListener("load", onImageLoad, true);
      container.removeEventListener("wheel", stopAnchoring);
      container.removeEventListener("touchmove", stopAnchoring);
      container.removeEventListener("keydown", stopAnchoring);
      if (anchorTimer !== null) window.clearTimeout(anchorTimer);
      anchorTimer = null;
      if (anchorStopRef.current === stopAnchoring) anchorStopRef.current = null;
    };
    container.addEventListener("load", onImageLoad, true);
    container.addEventListener("wheel", stopAnchoring, { passive: true });
    container.addEventListener("touchmove", stopAnchoring, { passive: true });
    container.addEventListener("keydown", stopAnchoring);
    anchorTimer = window.setTimeout(stopAnchoring, READING_ANCHOR_TIMEOUT_MS);
    anchorStopRef.current = stopAnchoring;

    return () => {
      anchorStopRef.current?.();
    };
  }, [restore, mode, doc.path, doc.hash]);

  // 宽度切换的阅读锚点(设计 D4):新宽度布局完成后按首块偏移差修正滚动
  // 位置,在绘制前完成,避免视口跳走或回到文档开头。
  useLayoutEffect(() => {
    const pending = widthAnchorRef.current;
    if (!pending) return;
    widthAnchorRef.current = null;
    const container = readonlyRef.current;
    if (!container || !pending.element.isConnected) return;
    const containerTop = container.getBoundingClientRect().top;
    const delta =
      pending.element.getBoundingClientRect().top - containerTop - pending.offset;
    if (delta !== 0) container.scrollTop += delta;
  }, [readingWidth]);

  // 现场捕获(设计 D2):只读正文的 scroll 与选区变化按约 400 ms 尾部防抖
  // 上报,文档打开时立即上报;编辑模式不挂监听;恢复应用前不产生任何上报。
  useEffect(() => {
    if (mode !== "readonly") return;
    if (chatPane !== "original") return;
    const container = readonlyRef.current;
    if (!container) return;

    let timer: number | null = null;
    const clear = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };
    const report = () => {
      clear();
      if (pendingRestoreRef.current) return;
      onReadingProgressRef.current?.({
        scrollTop: Math.round(container.scrollTop),
        selection: captureSelectionOffsets(container, window.getSelection()),
      });
    };
    const schedule = () => {
      if (pendingRestoreRef.current) return;
      clear();
      timer = window.setTimeout(report, READING_CAPTURE_DEBOUNCE_MS);
    };
    const onScroll = () => schedule();
    const onSelectionChange = () => schedule();

    container.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("selectionchange", onSelectionChange);
    if (!pendingRestoreRef.current) report();

    return () => {
      clear();
      container.removeEventListener("scroll", onScroll);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [doc.path, mode, chatPane]);

  // 切换工作区前的同步捕获入口:此刻的 DOM 即离开时的现场。
  const captureReading = useCallback((): ReadingPosition | null => {
    if (mode !== "readonly") return null;
    if (chatPane === "chat") {
      const saved = chatReturnRef.current;
      if (!saved || saved.docPath !== doc.path) return null;
      return { scrollTop: Math.round(saved.scrollTop), selection: null };
    }
    const container = readonlyRef.current;
    if (!container || pendingRestoreRef.current) return null;
    return {
      scrollTop: Math.round(container.scrollTop),
      selection: captureSelectionOffsets(container, window.getSelection()),
    };
  }, [mode, chatPane, doc.path]);

  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = captureReading;
    return () => {
      if (captureRef.current === captureReading) captureRef.current = null;
    };
  }, [captureRef, captureReading]);

  const handleContentClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;
    // Never navigate the WebView; only http(s) links leave the app.
    event.preventDefault();
    const href = anchor.getAttribute("href") ?? "";
    if (/^https?:\/\//i.test(href)) onOpenExternal(href);
  };

  /** 切换阅读宽度:先记录首块锚点,再由布局效应修正滚动位置。 */
  const handleReadingWidthChange = (next: ReadingWidth) => {
    if (next === readingWidth) return;
    const container = readonlyRef.current;
    if (container) {
      const containerTop = container.getBoundingClientRect().top;
      const anchor = Array.from(container.children).find(
        (child) => child.getBoundingClientRect().bottom > containerTop,
      );
      if (anchor) {
        widthAnchorRef.current = {
          element: anchor,
          offset: anchor.getBoundingClientRect().top - containerTop,
        };
      }
    }
    setReadingWidth(next);
  };

  return (
    <div className="document-view" data-reading-width={readingWidth}>
      <header className="flex flex-none items-end justify-between gap-4 border-b border-border px-6 py-3 max-[760px]:flex-col max-[760px]:items-start">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="m-0 min-w-0 truncate font-sans text-dialog-title font-semibold tracking-tight">
              {fileNameOf(doc.relativePath)}
            </h1>
            <ModeBadge mode={mode} />
            {isDirty ? (
              <Badge variant="notice" size="sm">
                未保存
              </Badge>
            ) : null}
            {showSaved && mode === "editing" ? (
              <Badge variant="primary" size="sm" role="status">
                已保存
              </Badge>
            ) : null}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="link"
                size="xs"
                className="mt-0.5 block max-w-full overflow-hidden text-ellipsis whitespace-nowrap p-0"
                aria-label={`复制路径：${doc.relativePath}`}
                onClick={() => void handleCopyPath()}
              >
                {doc.relativePath}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{doc.path}</TooltipContent>
          </Tooltip>
        </div>
        <div className="flex flex-none flex-wrap items-center justify-end gap-2 max-[760px]:justify-start">
          {mode === "readonly" && doc.kind === "markdown" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <ReadingWidthControl
                value={readingWidth}
                onChange={handleReadingWidthChange}
              />
              <TranslationControl
                phase={translation.phase}
                view={translation.view}
                done={translation.done}
                total={translation.total}
                onStart={translation.start}
                onShowOriginal={translation.showOriginal}
                onShowTranslated={translation.showTranslated}
              />
            </div>
          ) : null}
          {mode === "readonly" && doc.kind !== "yaml" && onEdit ? (
            <Button type="button" variant="default" onClick={onEdit}>
              编辑
            </Button>
          ) : mode === "editing" ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="default"
                    onClick={onSave}
                    disabled={isSaving || !isDirty}
                  >
                    {isSaving ? "保存中…" : "保存"}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>保存（Ctrl+S）</TooltipContent>
              </Tooltip>
              <Button
                type="button"
                variant="outline"
                onClick={onExitEdit}
                disabled={isSaving}
              >
                完成编辑
              </Button>
            </>
          ) : null}
        </div>
      </header>

      {conflict ? (
        <ConflictDialog
          message={conflict.message}
          onReload={onReloadConflict}
          onCancel={onDismissConflict}
        />
      ) : null}

      {mode === "readonly" && doc.kind === "yaml" ? (
        <ContextMenu onOpenChange={handleReadingMenuOpenChange}>
          <ContextMenuTrigger asChild>
            <article
              ref={readonlyRef}
              tabIndex={-1}
              className="yaml-view-body"
              aria-label={`文档内容：${doc.relativePath}`}
            >
              <YamlView content={doc.content} />
            </article>
          </ContextMenuTrigger>
          <ReadingMenuContent
            canCopy={readingSelection.length > 0}
            onCopy={() => void handleCopySelection()}
            onSelectAll={handleSelectAllReading}
            onClosed={() => readonlyRef.current?.focus()}
          />
        </ContextMenu>
      ) : mode === "readonly" ? (
        <Tabs
          value={chatPane}
          onValueChange={(value) => {
            if (value === "chat") {
              if (chatPane !== "chat") void handleOpenChat();
            } else {
              setChatPane("original");
            }
          }}
          className="document-sheet"
        >
          <TabsList variant="bookmark" aria-label="阅读视图">
            <TabsTrigger variant="bookmark" value="original">
              原文
            </TabsTrigger>
            <TabsTrigger variant="bookmark" value="chat">
              AI提问
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="original"
            forceMount
            hidden={chatPane === "chat"}
          >
            <ContextMenu onOpenChange={handleReadingMenuOpenChange}>
              <ContextMenuTrigger asChild>
                <article
                  ref={readonlyRef}
                  tabIndex={-1}
                  className="markdown-body"
                  aria-label={`文档内容：${doc.relativePath}`}
                  hidden={chatPane === "chat"}
                  onClick={handleContentClick}
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              </ContextMenuTrigger>
              <ReadingMenuContent
                canCopy={readingSelection.length > 0}
                onCopy={() => void handleCopySelection()}
                onSelectAll={handleSelectAllReading}
                onClosed={() => readonlyRef.current?.focus()}
                onAskAi={aiReady ? handleAskAi : undefined}
                canAskAi={readingSelection.trim().length > 0}
              />
            </ContextMenu>
          </TabsContent>
          <TabsContent value="chat" forceMount hidden={chatPane !== "chat"}>
            <AiChatDialog
              active={chatPane === "chat"}
              messages={chat.messages}
              inFlight={chat.inFlight}
              canRetry={chat.canRetry}
              selection={chatSelection}
              onContentClick={handleContentClick}
              onSend={(question, selection) => {
                const accepted = chat.send(question, selection);
                if (accepted) setChatSelection(null);
                return accepted;
              }}
              onRetry={chat.retry}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="editor-layout">
          <section className="editor-pane" aria-label="Markdown 源文本">
            <div className="pane-label">源文本（Markdown）</div>
            <ContextMenu onOpenChange={handleEditorMenuOpenChange}>
              <ContextMenuTrigger asChild>
                <div className="editor-context-anchor">
                  <MarkdownEditor
                    value={editorText}
                    onChange={onEditorChange}
                    findQuery={findQuery}
                    findActiveIndex={findActiveIndex}
                    onFindResults={onFindResults}
                    onActionsReady={(actions) => {
                      editorActionsRef.current = actions;
                    }}
                  />
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  editorActionsRef.current?.focus();
                }}
              >
                <ContextMenuItem
                  disabled={!editorHasSelection}
                  onSelect={() => void handleEditorClipboard("cut")}
                >
                  剪切
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={!editorHasSelection}
                  onSelect={() => void handleEditorClipboard("copy")}
                >
                  复制
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() => void editorActionsRef.current?.paste()}
                >
                  粘贴
                </ContextMenuItem>
                <ContextMenuItem
                  onSelect={() => editorActionsRef.current?.selectAll()}
                >
                  全选
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </section>
          <section className="preview-pane" aria-label="渲染预览">
            <div className="pane-label">
              预览
              {previewDegraded ? (
                <span className="text-label font-medium tracking-normal text-notice normal-case">
                  文档较大，预览可能延迟或降级
                </span>
              ) : null}
            </div>
            <article
              ref={previewRef}
              className="markdown-body preview-body"
              onClick={handleContentClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </section>
        </div>
      )}
    </div>
  );
}

export default DocumentView;
