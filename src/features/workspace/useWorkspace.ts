// Workspace + scan orchestration for the sidebar tree.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as commands from "../../api/commands";
import { subscribeScanEvents, type ScanEventHandlers } from "../../api/events";
import { errorMessage } from "../../lib/errors";
import type { TreeEntry, WorkspaceInfo } from "../../types/ipc";
import { resolveExcludePatterns } from "./scanExclusionStorage";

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

function mergeEntries(previous: TreeEntry[], incoming: TreeEntry[]): TreeEntry[] {
  if (incoming.length === 0) return previous;
  const merged = new Map(previous.map((entry) => [entry.id, entry]));
  for (const entry of incoming) merged.set(entry.id, entry);
  return Array.from(merged.values());
}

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
