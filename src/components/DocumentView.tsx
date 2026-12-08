import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { readImage } from "../api/commands";
import type { ConflictInfo, DocumentMode } from "../features/document/useDocument";
import { copyText } from "../lib/clipboard";
import {
  MAX_STATIC_HIGHLIGHTS,
  collectTextNodeMatches,
  type TextNodeMatch,
} from "../lib/find";
import { ImageCache } from "../lib/images";
import { notify } from "../lib/toast";
import type { DocumentContent } from "../types/ipc";
import { ConflictDialog } from "./ConflictDialog";
import { MarkdownEditor, type EditorActions } from "./MarkdownEditor";
import { ModeBadge } from "./ModeBadge";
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
  onFindResults: (matchCount: number, highlightedCount: number) => void;
  /** 远程工作区只读,不传该回调即隐藏编辑入口。 */
  onEdit?: () => void;
  onExitEdit: () => void;
  onSave: () => void;
  onEditorChange: (text: string) => void;
  onReloadConflict: () => void;
  onDismissConflict: () => void;
  onOpenExternal: (url: string) => void;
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
}

/** 阅读态右键菜单:克制保留"复制 / 全选"两项。 */
function ReadingMenuContent({
  canCopy,
  onCopy,
  onSelectAll,
  onClosed,
}: ReadingMenuContentProps) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content
        className="menu-content"
        onCloseAutoFocus={(event) => {
          // 焦点回到阅读区,不丢给 body。
          event.preventDefault();
          onClosed();
        }}
      >
        <ContextMenu.Item
          className="menu-item"
          disabled={!canCopy}
          onSelect={onCopy}
        >
          复制
        </ContextMenu.Item>
        <ContextMenu.Item className="menu-item" onSelect={onSelectAll}>
          全选
        </ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Portal>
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
  onFindResults,
  onEdit,
  onExitEdit,
  onSave,
  onEditorChange,
  onReloadConflict,
  onDismissConflict,
  onOpenExternal,
}: DocumentViewProps) {
  const readonlyRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const marksRef = useRef<HTMLElement[]>([]);
  const imageCache = useMemo(() => new ImageCache(readImage), []);
  const previousSavingRef = useRef(false);
  const [showSaved, setShowSaved] = useState(false);
  const [readingSelection, setReadingSelection] = useState("");
  const [editorHasSelection, setEditorHasSelection] = useState(false);
  const editorActionsRef = useRef<EditorActions | null>(null);

  const handleCopyPath = async () => {
    const copied = await copyText(doc.relativePath);
    notify({
      kind: copied ? "success" : "danger",
      message: copied ? "已复制" : "复制失败",
    });
  };

  const handleReadingMenuOpenChange = (open: boolean) => {
    if (open) setReadingSelection(window.getSelection()?.toString() ?? "");
  };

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

  const handleContentClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;
    // Never navigate the WebView; only http(s) links leave the app.
    event.preventDefault();
    const href = anchor.getAttribute("href") ?? "";
    if (/^https?:\/\//i.test(href)) onOpenExternal(href);
  };

  return (
    <div className="document-view">
      <header className="document-header">
        <div className="document-heading">
          <h1 className="document-title">{fileNameOf(doc.relativePath)}</h1>
          <button
            type="button"
            className="document-path"
            title={doc.path}
            aria-label={`复制路径：${doc.relativePath}`}
            onClick={() => void handleCopyPath()}
          >
            {doc.relativePath}
          </button>
        </div>
        <div className="document-actions">
          <ModeBadge mode={mode} />
          {isDirty ? <span className="dirty-badge">未保存</span> : null}
          {showSaved && mode === "editing" ? (
            <span className="saved-badge" role="status">
              已保存
            </span>
          ) : null}
          {mode === "readonly" && doc.kind !== "yaml" && onEdit ? (
            <button type="button" className="button primary" onClick={onEdit}>
              编辑
            </button>
          ) : mode === "editing" ? (
            <>
              <button
                type="button"
                className="button primary"
                onClick={onSave}
                disabled={isSaving || !isDirty}
                title="保存（Ctrl+S）"
              >
                {isSaving ? "保存中…" : "保存"}
              </button>
              <button
                type="button"
                className="button"
                onClick={onExitEdit}
                disabled={isSaving}
              >
                完成编辑
              </button>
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
        <ContextMenu.Root onOpenChange={handleReadingMenuOpenChange}>
          <ContextMenu.Trigger asChild>
            <article
              ref={readonlyRef}
              tabIndex={-1}
              className="yaml-view-body"
              aria-label={`文档内容：${doc.relativePath}`}
            >
              <YamlView content={doc.content} />
            </article>
          </ContextMenu.Trigger>
          <ReadingMenuContent
            canCopy={readingSelection.length > 0}
            onCopy={() => void handleCopySelection()}
            onSelectAll={handleSelectAllReading}
            onClosed={() => readonlyRef.current?.focus()}
          />
        </ContextMenu.Root>
      ) : mode === "readonly" ? (
        <ContextMenu.Root onOpenChange={handleReadingMenuOpenChange}>
          <ContextMenu.Trigger asChild>
            <article
              ref={readonlyRef}
              tabIndex={-1}
              className="markdown-body"
              aria-label={`文档内容：${doc.relativePath}`}
              onClick={handleContentClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </ContextMenu.Trigger>
          <ReadingMenuContent
            canCopy={readingSelection.length > 0}
            onCopy={() => void handleCopySelection()}
            onSelectAll={handleSelectAllReading}
            onClosed={() => readonlyRef.current?.focus()}
          />
        </ContextMenu.Root>
      ) : (
        <div className="editor-layout">
          <section className="editor-pane" aria-label="Markdown 源文本">
            <div className="pane-label">源文本（Markdown）</div>
            <ContextMenu.Root onOpenChange={handleEditorMenuOpenChange}>
              <ContextMenu.Trigger asChild>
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
              </ContextMenu.Trigger>
              <ContextMenu.Portal>
                <ContextMenu.Content
                  className="menu-content"
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    editorActionsRef.current?.focus();
                  }}
                >
                  <ContextMenu.Item
                    className="menu-item"
                    disabled={!editorHasSelection}
                    onSelect={() => void handleEditorClipboard("cut")}
                  >
                    剪切
                  </ContextMenu.Item>
                  <ContextMenu.Item
                    className="menu-item"
                    disabled={!editorHasSelection}
                    onSelect={() => void handleEditorClipboard("copy")}
                  >
                    复制
                  </ContextMenu.Item>
                  <ContextMenu.Item
                    className="menu-item"
                    onSelect={() => void editorActionsRef.current?.paste()}
                  >
                    粘贴
                  </ContextMenu.Item>
                  <ContextMenu.Item
                    className="menu-item"
                    onSelect={() => editorActionsRef.current?.selectAll()}
                  >
                    全选
                  </ContextMenu.Item>
                </ContextMenu.Content>
              </ContextMenu.Portal>
            </ContextMenu.Root>
          </section>
          <section className="preview-pane" aria-label="渲染预览">
            <div className="pane-label">
              预览
              {previewDegraded ? (
                <span className="preview-warning">文档较大，预览可能延迟或降级</span>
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
