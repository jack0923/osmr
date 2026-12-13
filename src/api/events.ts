// Scan event subscription. Every event carries `scanId`; the caller filters.

import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  RemoteOpenStage,
  ScanBatchEvent,
  ScanCancelledEvent,
  ScanFailedEvent,
  ScanFinishedEvent,
  ScanStartedEvent,
  ScanWarningEvent,
  UpdateSnapshot,
  WatchChangedEvent,
  WatchDeletedEvent,
  WatchEntriesEvent,
  WatchRenamedEvent,
  WatchRescanEvent,
} from "../types/ipc";

export interface ScanEventHandlers {
  onStarted?: (event: ScanStartedEvent) => void;
  onBatch?: (event: ScanBatchEvent) => void;
  onWarning?: (event: ScanWarningEvent) => void;
  onFinished?: (event: ScanFinishedEvent) => void;
  onCancelled?: (event: ScanCancelledEvent) => void;
  onFailed?: (event: ScanFailedEvent) => void;
}

function subscribe<T>(
  name: string,
  handler: ((payload: T) => void) | undefined,
  unlisteners: UnlistenFn[],
): Promise<void> {
  if (!handler) return Promise.resolve();
  return listen<T>(name, (event) => handler(event.payload)).then((unlisten) => {
    unlisteners.push(unlisten);
  });
}

/** Subscribe to all scan events; the returned function unsubscribes. */
export async function subscribeScanEvents(
  handlers: ScanEventHandlers,
): Promise<UnlistenFn> {
  const unlisteners: UnlistenFn[] = [];
  await Promise.all([
    subscribe("scan://started", handlers.onStarted, unlisteners),
    subscribe("scan://batch", handlers.onBatch, unlisteners),
    subscribe("scan://warning", handlers.onWarning, unlisteners),
    subscribe("scan://finished", handlers.onFinished, unlisteners),
    subscribe("scan://cancelled", handlers.onCancelled, unlisteners),
    subscribe("scan://failed", handlers.onFailed, unlisteners),
  ]);
  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
}

export interface WatchEventHandlers {
  onEntries?: (event: WatchEntriesEvent) => void;
  onDeleted?: (event: WatchDeletedEvent) => void;
  onRenamed?: (event: WatchRenamedEvent) => void;
  onChanged?: (event: WatchChangedEvent) => void;
  onRescan?: (event: WatchRescanEvent) => void;
}

/** 远程打开的阶段事件:连接 → 验证远程路径 → 完成。 */
export function subscribeRemoteOpenStages(
  handler: (event: RemoteOpenStage) => void,
): Promise<UnlistenFn> {
  return listen<RemoteOpenStage>("remote://open-stage", (event) =>
    handler(event.payload),
  );
}

/**
 * 第二实例转交打开请求的唤醒事件。payload 为空;前端收到后调用
 * `takeOpenRequests` drain 队列,避免事件早于订阅时丢失请求。
 */
export function subscribeOpenRequests(
  handler: () => void,
): Promise<UnlistenFn> {
  return listen<null>("open-request://pending", () => handler());
}

/** 更新状态机每次迁移推送一次完整快照(design D2)。 */
export function subscribeUpdateState(
  handler: (snapshot: UpdateSnapshot) => void,
): Promise<UnlistenFn> {
  return listen<UpdateSnapshot>("update://state", (event) => handler(event.payload));
}

/**
 * Subscribe to workspace watch events. Every payload carries the workspace
 * generation token (`openedAt`); callers filter stale generations.
 */
export async function subscribeWatchEvents(
  handlers: WatchEventHandlers,
): Promise<UnlistenFn> {
  const unlisteners: UnlistenFn[] = [];
  await Promise.all([
    subscribe("watch://entries", handlers.onEntries, unlisteners),
    subscribe("watch://deleted", handlers.onDeleted, unlisteners),
    subscribe("watch://renamed", handlers.onRenamed, unlisteners),
    subscribe("watch://changed", handlers.onChanged, unlisteners),
    subscribe("watch://rescan", handlers.onRescan, unlisteners),
  ]);
  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
}
