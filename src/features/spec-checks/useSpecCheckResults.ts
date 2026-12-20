// 规格检查结果 hook：复用工作区扫描条目与现有 read_document，
// 在工作区加载完成后计算 OpenSpec 检查结果，不持久化。

import { useEffect, useMemo, useState } from "react";
import * as commands from "../../api/commands";
import { errorMessage } from "../../lib/errors";
import {
  buildOpenSpecRepo,
  listOpenSpecChanges,
  listOpenSpecFiles,
  type OpenSpecChangeFolder,
} from "../../lib/openSpecRepo";
import { runSpecChecks, type SpecCheckResult } from "../../lib/specChecks";
import type { TreeEntry } from "../../types/ipc";

export type SpecCheckStatus = "idle" | "loading" | "ready" | "error";

export interface SpecCheckState {
  status: SpecCheckStatus;
  results: SpecCheckResult[];
  error: string | null;
}

export interface UseSpecCheckResultsOptions {
  entries: readonly TreeEntry[];
  rootPath: string | null;
  /** 扫描已结束且不在扫描中时才计算，避免把尚未到达的条目误判为缺失。 */
  ready: boolean;
}

const IDLE_STATE: SpecCheckState = {
  status: "idle",
  results: [],
  error: null,
};

const LOADING_STATE: SpecCheckState = {
  status: "loading",
  results: [],
  error: null,
};

function joinPath(rootPath: string, relativePath: string): string {
  return `${rootPath.replace(/[\\/]+$/, "")}/${relativePath}`;
}

export function useSpecCheckResults({
  entries,
  rootPath,
  ready,
}: UseSpecCheckResultsOptions): SpecCheckState {
  const paths = useMemo(() => listOpenSpecFiles(entries), [entries]);
  const pathsKey = paths.join("\n");
  const pathList = useMemo(() => (pathsKey ? pathsKey.split("\n") : []), [pathsKey]);
  const folders = useMemo(() => listOpenSpecChanges(entries), [entries]);
  const foldersKey = folders
    .map((folder) => `${folder.archived ? "archive/" : ""}${folder.slug}`)
    .join("\n");
  const folderList = useMemo(
    () =>
      foldersKey
        ? foldersKey.split("\n").map((key): OpenSpecChangeFolder => {
            const archived = key.startsWith("archive/");
            return {
              slug: archived ? key.slice("archive/".length) : key,
              archived,
            };
          })
        : [],
    [foldersKey],
  );
  const [state, setState] = useState<SpecCheckState>(IDLE_STATE);

  useEffect(() => {
    if (!rootPath) {
      setState(IDLE_STATE);
      return;
    }
    if (!ready) {
      setState(LOADING_STATE);
      return;
    }

    let cancelled = false;
    setState(LOADING_STATE);
    void (async () => {
      try {
        let firstError: unknown = null;
        const loaded = await Promise.all(
          pathList.map(async (relativePath) => {
            try {
              const document = await commands.readDocument(
                joinPath(rootPath, relativePath),
              );
              return { path: relativePath, content: document.content };
            } catch (reason) {
              // 单文件读取失败不阻塞其余文件；全部失败时下面报告错误态。
              firstError ??= reason;
              return null;
            }
          }),
        );
        if (cancelled) return;
        const files = loaded.filter(
          (file): file is { path: string; content: string } => file !== null,
        );
        if (pathList.length > 0 && files.length === 0 && firstError !== null) {
          setState({
            status: "error",
            results: [],
            error: errorMessage(firstError),
          });
          return;
        }
        const repo = buildOpenSpecRepo(files, undefined, folderList);
        setState({
          status: "ready",
          results: runSpecChecks(repo),
          error: null,
        });
      } catch (reason) {
        if (cancelled) return;
        setState({
          status: "error",
          results: [],
          error: errorMessage(reason),
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [rootPath, ready, pathList, folderList]);

  return state;
}
