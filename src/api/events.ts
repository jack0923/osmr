// Scan event subscription. Every event carries `scanId`; the caller filters.

import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ScanBatchEvent,
  ScanCancelledEvent,
  ScanFailedEvent,
  ScanFinishedEvent,
  ScanStartedEvent,
  ScanWarningEvent,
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
