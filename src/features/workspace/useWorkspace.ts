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
import type { TreeEntry, WorkspaceInfo } from "../../types/ipc";
import { resolveExcludePatterns } from "./scanExclusionStorage";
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
  openFolderDialog: () => Promise<string | null>;
  openWorkspace: (path: string) => Promise<boolean>;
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

  const openWorkspace = useCallback(
    async (path: string): Promise<boolean> => {
      setError(null);
      setWarnings([]);
      setEntries([]);
      setProgress(EMPTY_PROGRESS);
      setIsScanning(false);
      setScanFinished(false);
      retireCurrentScan();
      try {
        const info = await commands.openWorkspace(
          path,
          resolveExcludePatterns(path),
        );
        setWorkspace(info);
        watchTokenRef.current = info.openedAt;
        return await startScan();
      } catch (reason) {
        setError(errorMessage(reason));
        return false;
      }
    },
    [startScan, retireCurrentScan],
  );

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
    openFolderDialog,
    openWorkspace,
    refresh,
    cancel,
    clearError,
  };
}
