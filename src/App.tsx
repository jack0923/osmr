import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ListChecks, XIcon } from "lucide-react";
import {
  acknowledgeCloseRequest,
  takeOpenRequests,
  workspaceDataGet,
  workspaceDataSet,
} from "./api/commands";
import {
  Alert,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Kbd,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui";
import { DocumentView } from "./components/DocumentView";
import { EmptyState } from "./components/EmptyState";
import { FindBar } from "./components/FindBar";
import { SettingsDialog } from "./components/SettingsDialog";
import { SpecChecksPanel } from "./components/SpecChecksPanel";
import { SidePanel } from "./components/SidePanel";
import { useSidePanel } from "./components/useSidePanel";
import { ToastHost } from "./components/ToastHost";
import { UnsavedChangesDialog } from "./components/UnsavedChangesDialog";
import { WorkspacePicker } from "./components/WorkspacePicker";
import { WorkspaceTree } from "./components/WorkspaceTree";
import { useDocument } from "./features/document/useDocument";
import { useFind } from "./features/find/useFind";
import { useSpecCheckResults } from "./features/spec-checks/useSpecCheckResults";
import { useAppearance } from "./features/settings/useAppearance";
import { useUpdate } from "./features/update/useUpdate";
import { useWorkspace } from "./features/workspace/useWorkspace";
import {
  IGNORED_OPEN_PATHS_MESSAGE,
  resolveFirstSupportedOpenPath,
} from "./features/workspace/openPaths";
import {
  LAST_DOCUMENT_NAMESPACE,
  isSafeRelativePath,
  pushLastDocument,
} from "./features/workspace/lastDocument";
import {
  buildReadingSession,
  READING_SESSION_NAMESPACE,
  type ReadingDocumentSnapshot,
  type ReadingPosition,
  type ReadingRestore,
  type ReadingSessionSnapshot,
} from "./features/workspace/readingSession";
import { errorMessage } from "./lib/errors";
import type { SpecCheckResult } from "./lib/specChecks";
import type { SpecCheckHighlight } from "./lib/specCheckHighlight";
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
  const specChecks = useSpecCheckResults({
    entries: workspace.entries,
    rootPath: workspace.workspace?.rootPath ?? null,
    ready:
      workspace.workspace !== null &&
      workspace.scanFinished &&
      !workspace.isScanning,
  });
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
    openFileDialog,
    openWorkspace,
    openFileSession,
    openRemoteWorkspace,
    refreshRegistry,
    restoredReading,
    clearRestoredReading,
    clearError: clearWorkspaceError,
  } = workspace;
  const { install: installUpdate } = update;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const sidePanel = useSidePanel<"spec-checks">();
  const [checkHighlight, setCheckHighlight] = useState<SpecCheckHighlight | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [closePending, setClosePending] = useState(false);
  const [installPending, setInstallPending] = useState(false);
  const [uiError, setUiError] = useState<string | null>(null);
  // 本次打开的待还原现场(设计 D4):打开前设置,DocumentView 应用后保持原样,
  // 按对象身份只应用一次;下一次打开时替换。
  const [pendingReading, setPendingReading] =
    useState<ReadingDocumentSnapshot | null>(null);

  const documentRef = useRef(documentState);
  documentRef.current = documentState;
  const findRef = useRef(find);
  findRef.current = find;
  // 确认框开启期间到达的新打开请求最多保留最新一条,确认结束后再处理。
  const pendingRef = useRef<PendingAction | null>(null);
  pendingRef.current = pending;
  const queuedOpenRef = useRef<string[] | null>(null);
  // 当前确认框是否由打开请求触发(用于确认期间被更新的请求取代)。
  const pendingOpenRef = useRef(false);
  // 只读正文的同步捕获入口(DocumentView 注册),切换工作区前取现场。
  const readingCaptureRef = useRef<(() => ReadingPosition | null) | null>(null);
  // 现场写入串行化并按序列化内容去重,避免滚动期间的无效 IPC(设计 D2)。
  const readingWriteChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastReadingJsonRef = useRef<string | null>(null);

  const tree = useMemo(() => buildTree(workspace.entries), [workspace.entries]);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);

  useEffect(() => {
    setCheckHighlight(null);
  }, [workspace.workspace?.rootPath, workspace.workspace?.openedAt]);

  useEffect(() => {
    setCheckHighlight((current) =>
      current &&
      (documentState.mode !== "readonly" ||
        documentState.document?.relativePath !== current.relativePath)
        ? null
        : current,
    );
  }, [documentState.document?.path, documentState.document?.relativePath, documentState.mode]);

  // 工作区切换后按新容器的内容重新去重,避免旧工作区的写入记录误跳过。
  useEffect(() => {
    lastReadingJsonRef.current = null;
  }, [workspace.workspace?.rootPath, workspace.workspace?.openedAt]);

  /** 写入现场快照:串行、按序列化内容去重,失败静默不阻塞。 */
  const writeReadingSession = useCallback(
    (snapshot: ReadingSessionSnapshot): Promise<void> => {
      const serialized = JSON.stringify(snapshot);
      if (serialized === lastReadingJsonRef.current) {
        return readingWriteChainRef.current;
      }
      const run = readingWriteChainRef.current.then(async () => {
        try {
          await workspaceDataSet(READING_SESSION_NAMESPACE, snapshot);
          lastReadingJsonRef.current = serialized;
        } catch {
          // 静默:保存失败不打断阅读或工作区切换。
        }
      });
      readingWriteChainRef.current = run;
      return run;
    },
    [],
  );

  /** 只读正文的现场上报入口(DocumentView 防抖后调用)。 */
  const handleReadingProgress = useCallback(
    (position: ReadingPosition) => {
      const openDocument = documentRef.current.document;
      if (!openDocument) return;
      void writeReadingSession(
        buildReadingSession({
          relativePath: openDocument.relativePath,
          contentHash: openDocument.hash,
          scrollTop: position.scrollTop,
          selection: position.selection,
        }),
      );
    },
    [writeReadingSession],
  );

  /** 切换工作区前强制捕获现场并 await 落盘;无现场或失败时安静继续。 */
  const flushReadingSession = useCallback(async (): Promise<void> => {
    const openDocument = documentRef.current.document;
    if (!openDocument) return;
    const position = readingCaptureRef.current?.() ?? null;
    if (!position) return;
    await writeReadingSession(
      buildReadingSession({
        relativePath: openDocument.relativePath,
        contentHash: openDocument.hash,
        scrollTop: position.scrollTop,
        selection: position.selection,
      }),
    );
  }, [writeReadingSession]);

  const doOpenFile = useCallback(
    async (
      relativePath: string,
      options?: { restore?: ReadingDocumentSnapshot | null; highlight?: SpecCheckHighlight | null },
    ): Promise<boolean> => {
      const root = workspace.workspace?.rootPath;
      if (!root) return false;
      // 待还原现场须先于文档渲染设置,DocumentView 首次绘制即得到它;
      // 恢复期间由 DocumentView 暂停自动上报,防止 0 位置回写覆盖快照。
      setPendingReading(options?.restore ?? null);
      setExpanded((previous) => {
        const next = new Set(previous);
        for (const ancestor of ancestorsOf(relativePath)) next.add(ancestor);
        return next;
      });
      find.reset();
      const opened = await openDocument(toAbsolutePath(root, relativePath));
      if (opened) setCheckHighlight(options?.highlight ?? null);
      // 成功打开即记录现场;有待还原现场时跳过,由应用后的上报写入正确值。
      if (opened && !options?.restore) {
        void writeReadingSession(
          buildReadingSession({
            relativePath,
            contentHash: opened.hash,
            scrollTop: 0,
            selection: null,
          }),
        );
      }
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
      return opened !== null;
    },
    [workspace.workspace, openDocument, find, writeReadingSession],
  );

  const handleNavigateToRelativePath = useCallback(
    (relativePath: string, highlight?: SpecCheckHighlight | null) => {
      if (isDirty) {
        setInstallPending(false);
        pendingOpenRef.current = false;
        setPending(() => async () => {
          await doOpenFile(relativePath, { highlight });
        });
      } else {
        void doOpenFile(relativePath, { highlight });
      }
    },
    [isDirty, doOpenFile],
  );

  const handleSelectFile = useCallback(
    (node: TreeNode) => {
      if (node.kind !== "file") return;
      handleNavigateToRelativePath(node.relativePath);
    },
    [handleNavigateToRelativePath],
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
        // 离开工作区前落盘现场(写入仍落在旧工作区容器),失败不阻塞切换。
        await flushReadingSession();
        setPendingReading(null);
        await closeDocument();
        find.reset();
        setExpanded(new Set());
        await openWorkspace(path);
      };
      if (documentRef.current.isDirty) {
        setClosePending(false);
        setInstallPending(false);
        pendingOpenRef.current = true;
        setPending(() => run);
        return;
      }
      await run();
    },
    [openWorkspace, closeDocument, find, flushReadingSession],
  );

  /** 切换到目标工作区并直接打开其中文件;有未保存修改时先走既有守卫。 */
  const runWorkspaceOpen = useCallback(
    async (path: string, relativePath: string) => {
      const run = async () => {
        await flushReadingSession();
        setPendingReading(null);
        await closeDocument();
        find.reset();
        setExpanded(new Set());
        await openWorkspace(path, { openFile: relativePath });
      };
      if (documentRef.current.isDirty) {
        setClosePending(false);
        setInstallPending(false);
        pendingOpenRef.current = true;
        setPending(() => run);
        return;
      }
      await run();
    },
    [openWorkspace, closeDocument, find, flushReadingSession],
  );

  /** 打开单文件会话;有未保存修改时先走既有守卫。 */
  const runStandaloneOpen = useCallback(
    async (path: string) => {
      const run = async () => {
        await flushReadingSession();
        setPendingReading(null);
        await closeDocument();
        find.reset();
        setExpanded(new Set());
        await openFileSession(path);
      };
      if (documentRef.current.isDirty) {
        setClosePending(false);
        setInstallPending(false);
        pendingOpenRef.current = true;
        setPending(() => run);
        return;
      }
      await run();
    },
    [openFileSession, closeDocument, find, flushReadingSession],
  );

  /**
   * 统一处理运行中的打开请求:目录 -> 工作区;文件按后端归属判定选择
   * 原地打开、切换工作区或单文件会话。确认框开启期间最多排队最新一条。
   */
  const handleOpenPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      // 外部打开请求到达时收起选择器,避免旧弹窗遮挡新会话。
      setPickerOpen(false);
      if (pendingRef.current) {
        queuedOpenRef.current = [...paths];
        return;
      }
      try {
        // 多路径时只处理首个受支持路径,不受支持的路径不阻塞后续候选。
        const resolution = await resolveFirstSupportedOpenPath(paths);
        if (paths.length > 1) {
          notify({ kind: "danger", message: IGNORED_OPEN_PATHS_MESSAGE });
        }
        switch (resolution.kind) {
          case "directory":
            await runLocalOpen(resolution.path);
            break;
          case "workspaceFile":
            if (resolution.current) {
              if (documentRef.current.isDirty) {
                setClosePending(false);
                setInstallPending(false);
                pendingOpenRef.current = true;
                setPending(() => async () => {
                  await doOpenFile(resolution.relativePath);
                });
              } else {
                await doOpenFile(resolution.relativePath);
              }
            } else {
              await runWorkspaceOpen(
                resolution.displayPath,
                resolution.relativePath,
              );
            }
            break;
          case "standaloneFile":
            await runStandaloneOpen(resolution.path);
            break;
        }
      } catch (reason) {
        notify({ kind: "danger", message: errorMessage(reason) });
      }
    },
    [doOpenFile, runLocalOpen, runWorkspaceOpen, runStandaloneOpen],
  );

  /** 确认框结束后处理排队的最新打开请求。 */
  const processQueuedOpen = useCallback(() => {
    const queued = queuedOpenRef.current;
    queuedOpenRef.current = null;
    if (queued) void handleOpenPaths(queued);
  }, [handleOpenPaths]);

  /** 应用内“打开文件”入口:原生文件选择器 + 统一归属路由。 */
  const handleOpenFileDialog = useCallback(async () => {
    let selected: string | null = null;
    try {
      selected = await openFileDialog();
    } catch (reason) {
      setUiError(errorMessage(reason));
      return;
    }
    if (selected) await handleOpenPaths([selected]);
  }, [openFileDialog, handleOpenPaths]);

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
        setPendingReading(null);
        await closeDocument();
        find.reset();
        setExpanded(new Set());
      };
      if (documentRef.current.isDirty) {
        setPickerOpen(false);
        setInstallPending(false);
        setPending(() => async () => {
          try {
            // 切换前落盘现场(仍写入旧工作区容器),失败不阻塞切换。
            await flushReadingSession();
            await openRemoteWorkspace(connectionId, remotePath);
            await finishSwitch();
          } catch (reason) {
            setUiError(errorMessage(reason));
          }
        });
        return "deferred";
      }
      // 先落盘现场,再完成连接与验证:失败时当前工作区与已打开文档保持原样。
      await flushReadingSession();
      await openRemoteWorkspace(connectionId, remotePath);
      await finishSwitch();
      return "opened";
    },
    [openRemoteWorkspace, closeDocument, find, flushReadingSession],
  );

  const handlePendingSave = useCallback(async () => {
    setPendingBusy(true);
    const saved = await saveDocument();
    setPendingBusy(false);
    if (!saved) return;
    // 确认期间更新鲜的打开请求会取代当前待执行的打开动作。
    const superseded = pendingOpenRef.current && queuedOpenRef.current !== null;
    const action = superseded ? null : pending;
    pendingOpenRef.current = false;
    pendingRef.current = null;
    setPending(null);
    setClosePending(false);
    setInstallPending(false);
    if (action) await action();
    processQueuedOpen();
  }, [saveDocument, pending, processQueuedOpen]);

  const handlePendingDiscard = useCallback(async () => {
    setPendingBusy(true);
    await exitEdit(true);
    setPendingBusy(false);
    const superseded = pendingOpenRef.current && queuedOpenRef.current !== null;
    const action = superseded ? null : pending;
    pendingOpenRef.current = false;
    pendingRef.current = null;
    setPending(null);
    setClosePending(false);
    setInstallPending(false);
    if (action) await action();
    processQueuedOpen();
  }, [exitEdit, pending, processQueuedOpen]);

  const handleCancelPending = useCallback(() => {
    setPending(null);
    pendingRef.current = null;
    setClosePending(false);
    setInstallPending(false);
    pendingOpenRef.current = false;
    // 取消离开即放弃排队中的打开请求(规格:取消则请求不再执行)。
    queuedOpenRef.current = null;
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
      pendingOpenRef.current = false;
      setPending(() => runInstall);
      return;
    }
    void runInstall();
  }, [runInstall]);

  const handleExitEdit = useCallback(() => {
    if (isDirty) {
      setClosePending(false);
      setInstallPending(false);
      pendingOpenRef.current = false;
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
          pendingOpenRef.current = false;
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

  // 打开请求事件只订阅一次,始终调用最新的路由实现。
  const handleOpenPathsRef = useRef(handleOpenPaths);
  handleOpenPathsRef.current = handleOpenPaths;

  // 第二实例转交的请求:后端只发唤醒事件,前端 drain 队列后统一路由。
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    import("./api/events")
      .then(async ({ subscribeOpenRequests }) => {
        if (disposed) return;
        const cleanup = await subscribeOpenRequests(() => {
          void (async () => {
            try {
              const paths = await takeOpenRequests();
              await handleOpenPathsRef.current(paths);
            } catch (reason) {
              notify({ kind: "danger", message: errorMessage(reason) });
            }
          })();
        });
        if (disposed) cleanup();
        else unlisten = cleanup;
      })
      .catch(() => {
        // 非 Tauri 环境或事件不可用:忽略。
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // 窗口原生拖放:与启动参数共用归属路由与未保存守卫。
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/webview")
      .then(async ({ getCurrentWebview }) => {
        if (disposed) return;
        const cleanup = await getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type !== "drop") return;
          void handleOpenPathsRef.current(event.payload.paths);
        });
        if (disposed) cleanup();
        else unlisten = cleanup;
      })
      .catch(() => {
        // 拖放不可用(测试环境或平台限制):忽略。
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // Ctrl+O 打开文件:与选择器入口走同一条归属路由。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void handleOpenFileDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleOpenFileDialog]);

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

  // 一次性消费待恢复现场(设计 D4):经普通打开流程打开文档,并把位置数据
  // 交给 DocumentView;文档不在或读取失败时清错并安静停在待选态。按对象
  // 身份守卫兼容 StrictMode 双重挂载,同时允许之后每次打开工作区各自恢复。
  const consumedRestoreRef = useRef<ReadingRestore | null>(null);
  useEffect(() => {
    if (!restoredReading || consumedRestoreRef.current === restoredReading) return;
    consumedRestoreRef.current = restoredReading;
    void (async () => {
      const opened = await doOpenFile(restoredReading.relativePath, {
        restore: restoredReading.session,
      });
      clearRestoredReading();
      if (!opened) {
        setPendingReading(null);
        clearDocumentError();
      }
    })();
  }, [restoredReading, doOpenFile, clearRestoredReading, clearDocumentError]);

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
        title="打开工作区或文件开始阅读"
        description="选择一个本地文件夹或文件，或连接远程服务器。扫描与渲染在应用内完成，不上传任何内容。"
        action={
          <div className="flex flex-wrap justify-center gap-2.5">
            <Button
              type="button"
              variant="default"
              onClick={() => setPickerOpen(true)}
            >
              打开工作区
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleOpenFileDialog()}
            >
              打开文件
            </Button>
          </div>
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
        restore={pendingReading}
        onReadingProgress={handleReadingProgress}
        captureRef={readingCaptureRef}
        checkHighlight={checkHighlight}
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
          <Button
            type="button"
            variant="outline"
            onClick={() => setPickerOpen(true)}
          >
            重新选择工作区
          </Button>
        }
      />
    );
  } else if (workspace.isScanning) {
    content = (
      <EmptyState
        kind="scanning"
        title="正在扫描工作区…"
        description={`已发现 ${workspace.progress.filesFound} 个文档文件，界面保持可用。`}
        action={
          <Button
            type="button"
            variant="outline"
            onClick={() => void workspace.cancel()}
          >
            取消扫描
          </Button>
        }
      />
    );
  } else if (workspace.scanFinished && workspace.fileCount === 0) {
    content = (
      <EmptyState
        kind="empty"
        title="这里没有文档文件"
        description="所选文件夹中没有 .md、.markdown、.yml 或 .yaml 文件。可以刷新后重试，或选择其他文件夹。"
        action={
          <Button
            type="button"
            variant="outline"
            onClick={() => void workspace.refresh()}
          >
            刷新
          </Button>
        }
      />
    );
  } else {
    content = (
      <EmptyState
        kind="prompt"
        title="从左侧选择一个文档文件"
        description="文档默认以只读模式打开；点击“编辑”后才会进入编辑模式并显式保存。"
      />
    );
  }

  return (
    <TooltipProvider>
    <div className="flex h-screen flex-col bg-background">
      <header className="flex flex-none items-center justify-between gap-5 border-b border-border bg-background px-4 py-2.5 max-[760px]:flex-wrap">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="grid size-9 flex-none place-items-center rounded-xs bg-primary font-mono text-xs font-bold tracking-tight text-primary-foreground"
            aria-hidden="true"
          >
            M↓
          </span>
          <div className="min-w-0">
            <div className="text-base font-semibold tracking-widest uppercase">
              OpenSpecMarkdownReader
            </div>
            <p
              className="mt-px mb-0 max-w-80 overflow-hidden text-ellipsis whitespace-nowrap text-label text-text-muted"
              title={workspace.workspace?.displayPath}
              dir="rtl"
            >
              {workspace.workspace
                ? workspace.workspace.displayPath
                : "本地文档阅读与编辑"}
            </p>
          </div>
        </div>
        <div className="flex flex-none items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setSettingsOpen(true)}
            aria-label="设置"
          >
            设置
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={(event) => sidePanel.show("spec-checks", event.currentTarget)}
                aria-label="规格检查"
                aria-expanded={sidePanel.open && sidePanel.content === "spec-checks"}
                aria-controls={sidePanel.open ? "right-side-panel" : undefined}
              >
                <ListChecks aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>规格检查</TooltipContent>
          </Tooltip>
          {hasDocument ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => (find.isOpen ? find.close() : find.open())}
                  aria-label="文档内查找（Ctrl+F）"
                >
                  查找 <Kbd>Ctrl+F</Kbd>
                </Button>
              </TooltipTrigger>
              <TooltipContent>文档内查找（Ctrl+F）</TooltipContent>
            </Tooltip>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={() => setPickerOpen(true)}
          >
            打开工作区
          </Button>
          {workspace.workspace && !workspace.workspace.singleFile ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void workspace.refresh()}
              disabled={workspace.isScanning}
            >
              刷新
            </Button>
          ) : null}
        </div>
      </header>

      {displayedError ? (
        <Alert
          variant="destructive"
          role="alert"
          className="flex-none rounded-none border-x-0 border-t-0 px-4 py-2"
        >
          <span>{displayedError}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="hover:bg-secondary hover:text-text"
            onClick={dismissErrors}
            aria-label="关闭错误提示"
          >
            <XIcon aria-hidden="true" />
          </Button>
        </Alert>
      ) : null}

      {appearance.notice ? (
        <Alert
          variant="notice"
          role="status"
          className="flex-none rounded-none border-x-0 border-t-0 px-4 py-2"
        >
          <span>{appearance.notice}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="hover:bg-secondary hover:text-text"
            onClick={appearance.clearNotice}
            aria-label="关闭字体提示"
          >
            <XIcon aria-hidden="true" />
          </Button>
        </Alert>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside
          className="flex w-75 flex-none flex-col border-r border-border bg-secondary min-h-0 max-[980px]:w-62.5 max-[760px]:w-52.5"
          aria-label="工作区"
        >
          <div className="flex flex-none items-center justify-between px-3.5 pt-3 pb-2 text-xs font-semibold tracking-widest text-text-muted uppercase">
            <span>文档</span>
            <span
              className="rounded-full border border-line-strong bg-card px-2 py-0.5 font-mono text-xs tracking-normal text-text-soft"
              title="文档文件总数"
            >
              {workspace.fileCount}
            </span>
          </div>

          {workspace.isScanning ? (
            <Alert
              variant="default"
              role="status"
              className="mx-3 mb-2 items-center justify-start gap-1.5 rounded-control border-primary/20 bg-primary-soft px-2.5 py-1.5 text-primary-strong"
            >
              <Spinner aria-hidden="true" className="size-4" />
              <span>扫描中… 已发现 {workspace.progress.filesFound} 个文件</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => void workspace.cancel()}
              >
                取消
              </Button>
            </Alert>
          ) : null}

          {workspace.warnings.length > 0 ? (
            <Collapsible className="mx-3 mb-2 rounded-control border border-notice/25 bg-notice-soft px-2.5 py-1.5 text-label text-notice">
              <CollapsibleTrigger variant="strong">
                {workspace.warnings.length} 个目录无法访问
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-1.5 mb-0 max-h-30 list-disc overflow-auto pl-4 text-text-soft">
                  {workspace.warnings.slice(0, 50).map((warning, index) => (
                    <li key={`${warning.path}-${index}`}>
                      {warning.path || "（未知路径）"}：{warningReason(warning.reason)}
                    </li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          ) : null}

          {rows.length > 0 ? (
            <WorkspaceTree
              rows={rows}
              activeId={documentState.document?.relativePath ?? null}
              onToggle={handleToggle}
              onSelect={handleSelectFile}
            />
          ) : (
            <div className="px-4 py-5 text-form leading-dialog text-text-muted">
              {workspace.workspace
                ? workspace.isScanning
                  ? "正在扫描…"
                  : "没有文档文件"
                : "尚未打开文件夹"}
            </div>
          )}

          {workspace.workspace?.singleFile ? (
            <div className="mt-auto flex-none border-t border-border px-3.5 py-3">
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  const root = workspace.workspace?.rootPath;
                  if (root) void runLocalOpen(root);
                }}
              >
                打开所在文件夹
              </Button>
            </div>
          ) : null}
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1">
          <main
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
            aria-busy={documentState.loading}
          >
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
          {sidePanel.open && sidePanel.content ? (
            <SidePanel
              id="right-side-panel"
              title="规格检查"
              onClose={() => {
                setCheckHighlight(null);
                sidePanel.close();
              }}
            >
              {sidePanel.content === "spec-checks" ? (
                <SpecChecksPanel
                  status={specChecks.status}
                  results={specChecks.results}
                  error={specChecks.error}
                  hasWorkspace={workspace.workspace !== null}
                  onNavigate={(result: SpecCheckResult) => {
                    if (result.filePath) {
                      handleNavigateToRelativePath(
                        result.filePath,
                        result.anchor
                          ? { relativePath: result.filePath, anchor: result.anchor }
                          : null,
                      );
                    }
                  }}
                />
              ) : null}
            </SidePanel>
          ) : null}
        </div>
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
          onOpenFile={() => {
            setPickerOpen(false);
            void handleOpenFileDialog();
          }}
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
    </TooltipProvider>
  );
}

export default App;
