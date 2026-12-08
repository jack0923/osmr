import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { LoaderCircle, X } from "lucide-react";
import {
  acknowledgeCloseRequest,
  workspaceDataGet,
  workspaceDataSet,
} from "./api/commands";
import { DocumentView } from "./components/DocumentView";
import { EmptyState } from "./components/EmptyState";
import { FindBar } from "./components/FindBar";
import { SettingsDialog } from "./components/SettingsDialog";
import { ToastHost } from "./components/ToastHost";
import { UnsavedChangesDialog } from "./components/UnsavedChangesDialog";
import { WorkspacePicker } from "./components/WorkspacePicker";
import { WorkspaceTree } from "./components/WorkspaceTree";
import { useDocument } from "./features/document/useDocument";
import { useFind } from "./features/find/useFind";
import { useAppearance } from "./features/settings/useAppearance";
import { useUpdate } from "./features/update/useUpdate";
import { useWorkspace } from "./features/workspace/useWorkspace";
import {
  LAST_DOCUMENT_NAMESPACE,
  isSafeRelativePath,
  pushLastDocument,
} from "./features/workspace/lastDocument";
import { errorMessage } from "./lib/errors";
import { notify } from "./lib/toast";
import { ancestorsOf, buildTree, visibleRows, type TreeNode } from "./lib/tree";
import { useDelayedBusy } from "./lib/useDelayedBusy";

type PendingAction = () => void | Promise<void>;

function toAbsolutePath(rootPath: string, relativePath: string): string {
  const base = rootPath.replace(/[\\/]+$/, "");
  return `${base}/${relativePath}`;
}

function warningReason(reason: string): string {
  switch (reason) {
    case "permission_denied":
      return "权限不足";
    case "not_found":
      return "路径不存在";
    default:
      return "读取失败";
  }
}

export function App() {
  const workspace = useWorkspace();
  const documentState = useDocument();
  const find = useFind();
  const appearance = useAppearance();
  const update = useUpdate();
  const showDocumentLoading = useDelayedBusy(
    documentState.loading && documentState.document === null,
  );

  // Destructure the stable hook methods so callbacks can depend on plain
  // functions instead of their owner objects (react-hooks/exhaustive-deps
  // requires the whole object for `obj.method()` calls).
  const {
    openFile: openDocument,
    close: closeDocument,
    save: saveDocument,
    exitEdit,
    enterEdit,
    clearError: clearDocumentError,
    isDirty,
  } = documentState;
  const {
    openFolderDialog,
    openWorkspace,
    openRemoteWorkspace,
    refreshRegistry,
    restoredDocument,
    clearRestoredDocument,
    clearError: clearWorkspaceError,
  } = workspace;
  const { install: installUpdate } = update;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [closePending, setClosePending] = useState(false);
  const [installPending, setInstallPending] = useState(false);
  const [uiError, setUiError] = useState<string | null>(null);

  const documentRef = useRef(documentState);
  documentRef.current = documentState;
  const findRef = useRef(find);
  findRef.current = find;

  const tree = useMemo(() => buildTree(workspace.entries), [workspace.entries]);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);

  const doOpenFile = useCallback(
    async (relativePath: string): Promise<boolean> => {
      const root = workspace.workspace?.rootPath;
      if (!root) return false;
      setExpanded((previous) => {
        const next = new Set(previous);
        for (const ancestor of ancestorsOf(relativePath)) next.add(ancestor);
        return next;
      });
      find.reset();
      const opened = await openDocument(toAbsolutePath(root, relativePath));
      // 成功打开即合并进最后打开文档列表(设计 D10:去重置顶、上限 16);
      // 存储不可用时静默,不影响阅读。
      if (opened && isSafeRelativePath(relativePath)) {
        void (async () => {
          try {
            const previous = await workspaceDataGet(LAST_DOCUMENT_NAMESPACE);
            await workspaceDataSet(
              LAST_DOCUMENT_NAMESPACE,
              pushLastDocument(previous, relativePath),
            );
          } catch {
            // 静默:记录失败不打断阅读。
          }
        })();
      }
      return opened;
    },
    [workspace.workspace, openDocument, find],
  );

  const handleSelectFile = useCallback(
    (node: TreeNode) => {
      if (node.kind !== "file") return;
      if (isDirty) {
        setInstallPending(false);
        setPending(() => async () => {
          await doOpenFile(node.relativePath);
        });
      } else {
        void doOpenFile(node.relativePath);
      }
    },
    [isDirty, doOpenFile],
  );

  const handleToggle = useCallback((id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /** 关闭当前文档并打开本地工作区;有未保存修改时先走既有守卫。 */
  const runLocalOpen = useCallback(
    async (path: string) => {
      const run = async () => {
        await closeDocument();
        find.reset();
        setExpanded(new Set());
        await openWorkspace(path);
      };
      if (documentRef.current.isDirty) {
        setClosePending(false);
        setInstallPending(false);
        setPending(() => run);
        return;
      }
      await run();
    },
    [openWorkspace, closeDocument, find],
  );

  const handleOpenLocalFolder = useCallback(async () => {
    setPickerOpen(false);
    let selected: string | null = null;
    try {
      selected = await openFolderDialog();
    } catch (reason) {
      setUiError(errorMessage(reason));
      return;
    }
    if (!selected) return;
    await runLocalOpen(selected);
  }, [openFolderDialog, runLocalOpen]);

  const handleOpenLocalEntry = useCallback(
    (path: string) => {
      setPickerOpen(false);
      void runLocalOpen(path);
    },
    [runLocalOpen],
  );

  /**
   * 选择器发起的远程打开:成功由选择器关闭;脏文档守卫接管时返回
   * "deferred"(关闭选择器,保存/丢弃后继续);失败抛出给选择器内联呈现。
   */
  const requestRemoteOpen = useCallback(
    async (
      connectionId: string,
      remotePath: string,
    ): Promise<"opened" | "deferred"> => {
      const finishSwitch = async () => {
        await closeDocument();
        find.reset();
        setExpanded(new Set());
      };
      if (documentRef.current.isDirty) {
        setPickerOpen(false);
        setInstallPending(false);
        setPending(() => async () => {
          try {
            await openRemoteWorkspace(connectionId, remotePath);
            await finishSwitch();
          } catch (reason) {
            setUiError(errorMessage(reason));
          }
        });
        return "deferred";
      }
      // 先完成连接与验证:失败时当前工作区与已打开文档保持原样。
      await openRemoteWorkspace(connectionId, remotePath);
      await finishSwitch();
      return "opened";
    },
    [openRemoteWorkspace, closeDocument, find],
  );

  const handlePendingSave = useCallback(async () => {
    setPendingBusy(true);
    const saved = await saveDocument();
    setPendingBusy(false);
    if (!saved) return;
    const action = pending;
    setPending(null);
    setClosePending(false);
    setInstallPending(false);
    if (action) await action();
  }, [saveDocument, pending]);

  const handlePendingDiscard = useCallback(async () => {
    setPendingBusy(true);
    await exitEdit(true);
    setPendingBusy(false);
    const action = pending;
    setPending(null);
    setClosePending(false);
    setInstallPending(false);
    if (action) await action();
  }, [exitEdit, pending]);

  const handleCancelPending = useCallback(() => {
    setPending(null);
    setClosePending(false);
    setInstallPending(false);
  }, []);

  /** 安装并重启更新;失败文案经轻提示告知(设置面板同样可见)。 */
  const runInstall = useCallback(async () => {
    const message = await installUpdate();
    if (message) notify({ kind: "danger", message });
  }, [installUpdate]);

  /** 重启更新入口:先走与关闭窗口一致的未保存编辑确认。 */
  const requestInstall = useCallback(() => {
    if (documentRef.current.isDirty) {
      setClosePending(false);
      setInstallPending(true);
      setPending(() => runInstall);
      return;
    }
    void runInstall();
  }, [runInstall]);

  const handleExitEdit = useCallback(() => {
    if (isDirty) {
      setClosePending(false);
      setInstallPending(false);
      setPending(() => async () => {
        await exitEdit(false);
      });
    } else {
      void exitEdit(false);
    }
  }, [isDirty, exitEdit]);

  const handleEnterEdit = useCallback(async () => {
    const entered = await enterEdit();
    if (entered) find.close();
  }, [enterEdit, find]);

  const handleOpenExternal = useCallback((url: string) => {
    void openUrl(url).catch((reason) => setUiError(errorMessage(reason)));
  }, []);

  const dismissErrors = useCallback(() => {
    setUiError(null);
    clearDocumentError();
    clearWorkspaceError();
  }, [clearDocumentError, clearWorkspaceError]);

  // Warn before the native window closes with unsaved changes (FR-021).
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        if (disposed) return;
        const currentWindow = getCurrentWindow();
        unlisten = await currentWindow.onCloseRequested((event) => {
          // Prove the webview is alive: the Rust watchdog force-closes when
          // this acknowledgement never arrives (dead or hung WebView2).
          void acknowledgeCloseRequest().catch(() => {});
          if (!documentRef.current.isDirty) return;
          event.preventDefault();
          // The prompt renders inside the window, so surface it when the
          // close request came from the taskbar while minimized.
          void currentWindow.unminimize().catch(() => {});
          void currentWindow.setFocus().catch(() => {});
          setClosePending(true);
          setInstallPending(false);
          setPending(() => async () => {
            await currentWindow.destroy();
          });
        });
      })
      .catch(() => {
        // Non-Tauri environment (tests, browser preview).
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // 更新就绪轻提示(design D5):每个版本只提示一次;设置面板打开时由面板
  // 呈现就绪状态,忽略提示后仍可在设置面板安装。
  const notifiedUpdateRef = useRef<string | null>(null);
  useEffect(() => {
    if (settingsOpen) return;
    const snapshot = update.snapshot;
    if (!snapshot || snapshot.phase !== "ready" || !snapshot.version) return;
    if (notifiedUpdateRef.current === snapshot.version) return;
    notifiedUpdateRef.current = snapshot.version;
    notify({
      kind: "success",
      message: `新版本 ${snapshot.version} 已就绪`,
      durationMs: 8000,
      action: { label: "重启更新", onClick: requestInstall },
    });
  }, [update.snapshot, requestInstall, settingsOpen]);

  // 启动恢复连带的最后文档(设计 D10):打开它,失败(文件已不在等)时安静
  // 清除错误并回到文档待选页。ref 守卫兼容 StrictMode 双重挂载,只消费一次。
  const consumedRestoreRef = useRef(false);
  useEffect(() => {
    if (!restoredDocument || consumedRestoreRef.current) return;
    consumedRestoreRef.current = true;
    void (async () => {
      const opened = await doOpenFile(restoredDocument);
      clearRestoredDocument();
      if (!opened) clearDocumentError();
    })();
  }, [restoredDocument, doOpenFile, clearRestoredDocument, clearDocumentError]);

  // Keyboard shortcuts: Ctrl/Cmd+F find, Ctrl/Cmd+S save, Esc close find.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const withModifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (withModifier && key === "f") {
        if (documentRef.current.document) {
          event.preventDefault();
          findRef.current.open();
        }
        return;
      }
      if (withModifier && key === "s") {
        if (documentRef.current.mode === "editing") {
          event.preventDefault();
          void documentRef.current.save();
        }
        return;
      }
      if (event.key === "Escape" && findRef.current.isOpen) {
        findRef.current.close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const displayedError = uiError ?? documentState.error;
  const hasDocument = documentState.document !== null;

  let content: ReactNode;
  if (!workspace.workspace) {
    content = (
      <EmptyState
        kind="welcome"
        title="打开一个工作区开始阅读"
        description="选择一个本地文件夹，或连接远程服务器。扫描与渲染在应用内完成，不上传任何内容。"
        action={
          <button
            type="button"
            className="button primary"
            onClick={() => setPickerOpen(true)}
          >
            打开工作区
          </button>
        }
      />
    );
  } else if (documentState.document) {
    content = (
      <DocumentView
        document={documentState.document}
        mode={documentState.mode}
        html={documentState.html}
        editorText={documentState.editorText}
        isDirty={documentState.isDirty}
        isSaving={documentState.isSaving}
        conflict={documentState.conflict}
        previewDegraded={documentState.previewDegraded}
        findQuery={find.query}
        findActiveIndex={find.activeIndex}
        onFindResults={find.reportResults}
        onEdit={
          workspace.workspace?.kind === "remote"
            ? undefined
            : () => void handleEnterEdit()
        }
        onExitEdit={handleExitEdit}
        onSave={() => void documentState.save()}
        onEditorChange={documentState.changeText}
        onReloadConflict={() => void documentState.reloadFromDisk()}
        onDismissConflict={documentState.dismissConflict}
        onOpenExternal={handleOpenExternal}
      />
    );
  } else if (showDocumentLoading) {
    content = <EmptyState kind="loading" title="正在打开文档…" />;
  } else if (workspace.error) {
    content = (
      <EmptyState
        kind="error"
        title="无法打开工作区"
        description={workspace.error}
        action={
          <button
            type="button"
            className="button"
            onClick={() => setPickerOpen(true)}
          >
            重新选择工作区
          </button>
        }
      />
    );
  } else if (workspace.isScanning) {
    content = (
      <EmptyState
        kind="scanning"
        title="正在扫描工作区…"
        description={`已发现 ${workspace.progress.filesFound} 个 Markdown 文件，界面保持可用。`}
        action={
          <button
            type="button"
            className="button"
            onClick={() => void workspace.cancel()}
          >
            取消扫描
          </button>
        }
      />
    );
  } else if (workspace.scanFinished && workspace.fileCount === 0) {
    content = (
      <EmptyState
        kind="empty"
        title="这里没有 Markdown 文件"
        description="所选文件夹中没有 .md 或 .markdown 文件。可以刷新后重试，或选择其他文件夹。"
        action={
          <button
            type="button"
            className="button"
            onClick={() => void workspace.refresh()}
          >
            刷新
          </button>
        }
      />
    );
  } else {
    content = (
      <EmptyState
        kind="prompt"
        title="从左侧选择一个 Markdown 文件"
        description="文档默认以只读模式打开；点击“编辑”后才会进入编辑模式并显式保存。"
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            M↓
          </span>
          <div className="brand-text">
            <h1>OpenSpecMarkdownReader</h1>
            <p title={workspace.workspace?.displayPath}>
              {workspace.workspace
                ? workspace.workspace.displayPath
                : "本地 Markdown 阅读与编辑"}
            </p>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="button ghost"
            onClick={() => setSettingsOpen(true)}
            aria-label="设置"
          >
            设置
          </button>
          {hasDocument ? (
            <button
              type="button"
              className="button ghost"
              onClick={() => (find.isOpen ? find.close() : find.open())}
              title="文档内查找（Ctrl+F）"
            >
              查找 <kbd>Ctrl+F</kbd>
            </button>
          ) : null}
          <button
            type="button"
            className="button"
            onClick={() => setPickerOpen(true)}
          >
            打开工作区
          </button>
          {workspace.workspace ? (
            <button
              type="button"
              className="button"
              onClick={() => void workspace.refresh()}
              disabled={workspace.isScanning}
            >
              刷新
            </button>
          ) : null}
        </div>
      </header>

      {displayedError ? (
        <div className="error-banner" role="alert">
          <span>{displayedError}</span>
          <button
            type="button"
            className="icon-button"
            onClick={dismissErrors}
            aria-label="关闭错误提示"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {appearance.notice ? (
        <div className="notice-banner" role="status">
          <span>{appearance.notice}</span>
          <button
            type="button"
            className="icon-button"
            onClick={appearance.clearNotice}
            aria-label="关闭字体提示"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="app-body">
        <aside className="sidebar" aria-label="工作区">
          <div className="sidebar-header">
            <span>文档</span>
            <span className="sidebar-count" title="Markdown 文件总数">
              {workspace.fileCount}
            </span>
          </div>

          {workspace.isScanning ? (
            <div className="scan-status" role="status">
              <LoaderCircle
                className="spinner"
                size={16}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>扫描中… 已发现 {workspace.progress.filesFound} 个文件</span>
              <button
                type="button"
                className="link-button"
                onClick={() => void workspace.cancel()}
              >
                取消
              </button>
            </div>
          ) : null}

          {workspace.warnings.length > 0 ? (
            <details className="scan-warnings">
              <summary>{workspace.warnings.length} 个目录无法访问</summary>
              <ul>
                {workspace.warnings.slice(0, 50).map((warning, index) => (
                  <li key={`${warning.path}-${index}`}>
                    {warning.path || "（未知路径）"}：{warningReason(warning.reason)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {rows.length > 0 ? (
            <WorkspaceTree
              rows={rows}
              activeId={documentState.document?.relativePath ?? null}
              onToggle={handleToggle}
              onSelect={handleSelectFile}
            />
          ) : (
            <div className="sidebar-empty">
              {workspace.workspace
                ? workspace.isScanning
                  ? "正在扫描…"
                  : "没有 Markdown 文件"
                : "尚未打开文件夹"}
            </div>
          )}
        </aside>

        <main className="content" aria-busy={documentState.loading}>
          {find.isOpen && hasDocument ? (
            <FindBar
              query={find.query}
              matchCount={find.matchCount}
              highlightedCount={find.highlightedCount}
              activeIndex={find.activeIndex}
              scopeLabel={
                documentState.mode === "editing"
                  ? "源文本"
                  : documentState.document?.kind === "yaml"
                    ? "YAML 文本"
                    : "可见文本"
              }
              onQueryChange={find.setQuery}
              onNext={find.next}
              onPrevious={find.previous}
              onClose={find.close}
            />
          ) : null}
          {content}
        </main>
      </div>

      {settingsOpen ? (
        <SettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          update={{
            snapshot: update.snapshot,
            outcome: update.outcome,
            error: update.error,
            onCheck: () => void update.check(),
            onInstall: requestInstall,
          }}
        />
      ) : null}

      {pickerOpen ? (
        <WorkspacePicker
          recent={workspace.recent}
          onClose={() => setPickerOpen(false)}
          onOpenLocalFolder={() => void handleOpenLocalFolder()}
          onOpenLocalEntry={handleOpenLocalEntry}
          requestRemoteOpen={requestRemoteOpen}
          onRemoveRecent={(key) => void workspace.removeRecent(key)}
          onRegistryChanged={() => void refreshRegistry()}
        />
      ) : null}

      {pending ? (
        <UnsavedChangesDialog
          busy={pendingBusy}
          message={
            closePending
              ? "关闭应用前，当前文档有未保存的修改。要保存吗？"
              : installPending
                ? "更新会重启应用，当前文档有未保存的修改。要保存吗？"
                : "当前操作会离开当前文档，未保存的修改将丢失。要保存吗？"
          }
          error={documentState.conflict?.message ?? documentState.error ?? null}
          onSave={() => void handlePendingSave()}
          onDiscard={() => void handlePendingDiscard()}
          onCancel={handleCancelPending}
        />
      ) : null}

      <ToastHost />
    </div>
  );
}

export default App;
