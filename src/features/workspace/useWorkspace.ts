// Workspace + scan orchestration for the sidebar tree.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as commands from "../../api/commands";
import {
  subscribeScanEvents,
  subscribeWatchEvents,
  type ScanEventHandlers,
  type WatchEventHandlers,
} from "../../api/events";
import { errorMessage } from "../../lib/errors";
import type {
  TreeEntry,
  WorkspaceInfo,
  WorkspaceRegistryEntry,
} from "../../types/ipc";
import {
  LAST_DOCUMENT_NAMESPACE,
  parseLastDocumentRecord,
} from "./lastDocument";
import {
  READING_SESSION_NAMESPACE,
  activeReadingDocument,
  parseReadingSession,
  type ReadingRestore,
} from "./readingSession";
import {
  applyRenames,
  mergeEntries,
  pruneEmptyAncestors,
  removePaths,
} from "./treePatch";

export interface ScanProgress {
  directoriesScanned: number;
  filesFound: number;
}

export interface ScanWarningInfo {
  path: string;
  reason: string;
}

export interface UseWorkspaceResult {
  workspace: WorkspaceInfo | null;
  entries: TreeEntry[];
  isScanning: boolean;
  scanFinished: boolean;
  progress: ScanProgress;
  warnings: ScanWarningInfo[];
  error: string | null;
  fileCount: number;
  recent: WorkspaceRegistryEntry[];
  /** 本次打开工作区的待恢复现场;App 消费后应立即 clear。 */
  restoredReading: ReadingRestore | null;
  openFolderDialog: () => Promise<string | null>;
  openWorkspace: (path: string, options?: { quiet?: boolean }) => Promise<boolean>;
  /** 打开远程工作区;失败时抛出原始 AppError(调用方按 code 分流提示)。 */
  openRemoteWorkspace: (connectionId: string, remotePath: string) => Promise<void>;
  refreshRegistry: () => Promise<void>;
  removeRecent: (key: string) => Promise<void>;
  clearRestoredReading: () => void;
  refresh: () => Promise<void>;
  cancel: () => Promise<void>;
  clearError: () => void;
}

const EMPTY_PROGRESS: ScanProgress = { directoriesScanned: 0, filesFound: 0 };

export function useWorkspace(): UseWorkspaceResult {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [entries, setEntries] = useState<TreeEntry[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanFinished, setScanFinished] = useState(false);
  const [progress, setProgress] = useState<ScanProgress>(EMPTY_PROGRESS);
  const [warnings, setWarnings] = useState<ScanWarningInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<WorkspaceRegistryEntry[]>([]);
  const [restoredReading, setRestoredReading] = useState<ReadingRestore | null>(null);
  const scanIdRef = useRef<string | null>(null);
  const ignoredScanIdsRef = useRef<Set<string>>(new Set());
  const settledScanIdsRef = useRef<Set<string>>(new Set());
  // 监听事件的世代令牌(设计 D6):非当前工作区的事件一律拒绝。
  const watchTokenRef = useRef<number | null>(null);
  // 让一次性注册的 watch 订阅能调用最新的 refresh。
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  const retireCurrentScan = useCallback(() => {
    const current = scanIdRef.current;
    if (current) ignoredScanIdsRef.current.add(current);
    scanIdRef.current = null;
  }, []);

  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;

    const matches = (scanId: string): boolean => {
      // Never adopt events from a scan we cancelled/replaced.
      if (ignoredScanIdsRef.current.has(scanId)) return false;
      if (scanIdRef.current === null) {
        scanIdRef.current = scanId;
        return true;
      }
      return scanIdRef.current === scanId;
    };

    const handlers: ScanEventHandlers = {
      onStarted: (event) => {
        if (!matches(event.scanId)) return;
        setIsScanning(true);
      },
      onBatch: (event) => {
        if (!matches(event.scanId)) return;
        setProgress({
          directoriesScanned: event.directoriesScanned,
          filesFound: event.filesFound,
        });
        setEntries((previous) => mergeEntries(previous, event.entries));
      },
      onWarning: (event) => {
        if (!matches(event.scanId)) return;
        setWarnings((previous) => [
          ...previous,
          { path: event.path, reason: event.reason },
        ]);
      },
      onFinished: (event) => {
        if (!matches(event.scanId)) return;
        settledScanIdsRef.current.add(event.scanId);
        setProgress({
          directoriesScanned: event.directoriesScanned,
          filesFound: event.filesFound,
        });
        setIsScanning(false);
        setScanFinished(true);
        setWorkspace((previous) =>
          previous ? { ...previous, status: "ready" } : previous,
        );
      },
      onCancelled: (event) => {
        if (!matches(event.scanId)) return;
        settledScanIdsRef.current.add(event.scanId);
        setProgress((previous) => ({
          ...previous,
          filesFound: event.filesFound,
        }));
        setIsScanning(false);
        setScanFinished(false);
      },
      onFailed: (event) => {
        if (!matches(event.scanId)) return;
        settledScanIdsRef.current.add(event.scanId);
        setIsScanning(false);
        setScanFinished(true);
        setError(errorMessage(event.error));
        setWorkspace((previous) =>
          previous ? { ...previous, status: "error" } : previous,
        );
      },
    };

    subscribeScanEvents(handlers)
      .then((cleanup) => {
        if (disposed) cleanup();
        else unsubscribe = cleanup;
      })
      .catch((reason) => setError(errorMessage(reason)));

    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, []);

  // 监听事件订阅(workspace-watching):世代令牌过滤 + 幂等 patch。
  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;

    const matchesToken = (openedAt: number): boolean =>
      watchTokenRef.current === openedAt;

    const handlers: WatchEventHandlers = {
      onEntries: (event) => {
        if (!matchesToken(event.openedAt)) return;
        setEntries((previous) => mergeEntries(previous, event.entries));
      },
      onDeleted: (event) => {
        if (!matchesToken(event.openedAt)) return;
        setEntries((previous) =>
          pruneEmptyAncestors(removePaths(previous, event.paths)),
        );
      },
      onRenamed: (event) => {
        if (!matchesToken(event.openedAt)) return;
        setEntries((previous) => applyRenames(previous, event.renames));
      },
      onChanged: (event) => {
        // 预留事件线:本轮无任何 UI 动作(change-annotations 消费)。
        if (!matchesToken(event.openedAt)) return;
      },
      onRescan: async (event) => {
        // 监听溢出/背压兜底:走既有 refresh 全量重扫(设计 D7)。
        if (!matchesToken(event.openedAt)) return;
        await refreshRef.current();
      },
    };

    subscribeWatchEvents(handlers)
      .then((cleanup) => {
        if (disposed) cleanup();
        else unsubscribe = cleanup;
      })
      .catch((reason) => setError(errorMessage(reason)));

    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, []);

  const openFolderDialog = useCallback(async (): Promise<string | null> => {
    const selection = await open({
      directory: true,
      multiple: false,
      title: "选择 Markdown 工作区",
    });
    if (typeof selection === "string") return selection;
    if (Array.isArray(selection) && typeof selection[0] === "string") {
      return selection[0];
    }
    return null;
  }, []);

  const startScan = useCallback(async (): Promise<boolean> => {
    try {
      const { scanId } = await commands.scanWorkspace();
      scanIdRef.current = scanId;
      // A fast scan can emit its terminal event before this response arrives
      // (events may outrun the invoke response). In that case the scan has
      // already settled; re-enabling the scanning state here would leave the
      // UI stuck on "扫描中" forever.
      if (settledScanIdsRef.current.has(scanId)) return true;
      setIsScanning(true);
      setScanFinished(false);
      return true;
    } catch (reason) {
      setIsScanning(false);
      setError(errorMessage(reason));
      return false;
    }
  }, []);

  // 最近工作区列表:读取注册表,失败时静默保持现状(不影响工作区操作)。
  const refreshRegistry = useCallback(async (): Promise<void> => {
    try {
      const response = await commands.workspaceRegistry();
      setRecent(response.entries);
    } catch {
      // 注册表不可用:留空列表,不产生报错 UI。
    }
  }, []);

  // 打开成功后读取该工作区的现场(设计 D4):优先 reading-session 的活动文档,
  // 无有效快照时回退 last-document 末项(仅打开文档、不还原位置)。
  // 读取失败一律静默,停在文档待选态。
  const readRestoreTarget = useCallback(async (): Promise<ReadingRestore | null> => {
    try {
      const value = await commands.workspaceDataGet(READING_SESSION_NAMESPACE);
      const active = activeReadingDocument(parseReadingSession(value));
      if (active) {
        return { relativePath: active.relativePath, session: active };
      }
    } catch {
      // 现场读取失败:按无现场处理,继续回退。
    }
    try {
      const value = await commands.workspaceDataGet(LAST_DOCUMENT_NAMESPACE);
      const relativePath = parseLastDocumentRecord(value);
      if (relativePath) return { relativePath, session: null };
    } catch {
      // 存储不可用:安静停在文档待选态。
    }
    return null;
  }, []);

  // 打开成功后重置旧视图并启动扫描;失败路径不触碰当前工作区(规格:
  // 打开失败时当前已打开的工作区不受影响)。
  const applyOpenedWorkspace = useCallback(
    async (info: WorkspaceInfo): Promise<boolean> => {
      setWarnings([]);
      setEntries([]);
      setProgress(EMPTY_PROGRESS);
      setIsScanning(false);
      setScanFinished(false);
      setRestoredReading(null);
      retireCurrentScan();
      setWorkspace(info);
      watchTokenRef.current = info.openedAt;
      // 后端已完成登记,刷新最近列表使其顺序与内容保持最新;
      // 等待刷新完成,确保选择器关闭后再次打开时条目状态已更新。
      await refreshRegistry();
      const started = await startScan();
      // 启动、切换与手动打开共享同一恢复读取路径;失败安静降级。
      setRestoredReading(await readRestoreTarget());
      return started;
    },
    [startScan, retireCurrentScan, refreshRegistry, readRestoreTarget],
  );

  const openWorkspace = useCallback(
    async (path: string, options?: { quiet?: boolean }): Promise<boolean> => {
      setError(null);
      try {
        const info = await commands.openWorkspace(path);
        return await applyOpenedWorkspace(info);
      } catch (reason) {
        if (!options?.quiet) setError(errorMessage(reason));
        return false;
      }
    },
    [applyOpenedWorkspace],
  );

  const openRemoteWorkspace = useCallback(
    async (connectionId: string, remotePath: string): Promise<void> => {
      setError(null);
      const info = await commands.openRemoteWorkspace(connectionId, remotePath);
      await applyOpenedWorkspace(info);
    },
    [applyOpenedWorkspace],
  );

  // 启动恢复失败时持久标记远程条目不可用(规格:安静回退 + 不可用标记)。
  const markUnavailable = useCallback(async (key: string): Promise<void> => {
    try {
      await commands.workspaceRegistryMarkUnavailable(key);
    } catch {
      // 标记失败不阻塞启动;下次读取注册表仍按持久状态展示。
    }
    setRecent((previous) =>
      previous.map((entry) =>
        entry.key === key ? { ...entry, available: false } : entry,
      ),
    );
  }, []);

  // 启动恢复(workspace-persistence 规格):取最近且路径仍存在的一条自动
  // 打开;无记录、全部失效或注册表不可用时安静留在空状态。打开本身复用
  // openWorkspace / openRemoteWorkspace,现场恢复由同一路径完成(设计 D4)。
  // disposed 守卫兼容 StrictMode 的双重挂载,确保只恢复一次。
  useEffect(() => {
    let disposed = false;
    void (async () => {
      try {
        const response = await commands.workspaceRegistry();
        if (disposed) return;
        setRecent(response.entries);
        const target = response.entries.find((entry) => entry.available);
        if (!target) return;

        if (target.connectionId && target.remotePath) {
          try {
            await openRemoteWorkspace(target.connectionId, target.remotePath);
          } catch (reason) {
            // 远程恢复失败:安静回退空状态并标记条目不可用(规格)。
            console.error("remote workspace restore failed", reason);
            if (!disposed) await markUnavailable(target.key);
          }
        } else {
          await openWorkspace(target.displayPath, { quiet: true });
        }
      } catch (reason) {
        // 安静回退空状态,不新增报错 UI(规格:恢复失败不阻塞启动)。
        console.error("workspace restore failed", reason);
      }
    })();
    return () => {
      disposed = true;
    };
  }, [openWorkspace, openRemoteWorkspace, markUnavailable]);

  const refresh = useCallback(async (): Promise<void> => {
    if (!workspace) return;
    const previousScan = scanIdRef.current;
    if (previousScan) {
      try {
        await commands.cancelScan(previousScan);
      } catch {
        // Cancelling an already-finished scan is an idempotent success.
      }
    }
    setError(null);
    setWarnings([]);
    setEntries([]);
    setProgress(EMPTY_PROGRESS);
    setScanFinished(false);
    retireCurrentScan();
    await startScan();
  }, [workspace, startScan, retireCurrentScan]);

  // 令 watch 订阅里的 onRescan 始终调用最新版本的 refresh。
  refreshRef.current = refresh;

  const cancel = useCallback(async (): Promise<void> => {
    const scanId = scanIdRef.current;
    if (!scanId) return;
    try {
      await commands.cancelScan(scanId);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  // 消费方处理完恢复项后调用,避免旧现场被误套到下一工作区(设计 D4)。
  const clearRestoredReading = useCallback(() => setRestoredReading(null), []);

  // 移除最近工作区条目:后端删除记录与数据后,本地列表即时刷新。
  const removeRecent = useCallback(async (key: string): Promise<void> => {
    try {
      await commands.workspaceRegistryRemove(key);
      setRecent((previous) => previous.filter((entry) => entry.key !== key));
    } catch {
      // 移除失败时列表保持原样,静默处理。
    }
  }, []);

  const fileCount = useMemo(
    () => entries.filter((entry) => entry.kind === "file").length,
    [entries],
  );

  return {
    workspace,
    entries,
    isScanning,
    scanFinished,
    progress,
    warnings,
    error,
    fileCount,
    recent,
    restoredReading,
    openFolderDialog,
    openWorkspace,
    openRemoteWorkspace,
    refreshRegistry,
    removeRecent,
    clearRestoredReading,
    refresh,
    cancel,
    clearError,
  };
}
