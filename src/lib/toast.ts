import { useSyncExternalStore } from "react";

/**
 * 全局瞬态提示服务:任意模块可调用 `notify()`,由 App 根的 `ToastHost`
 * 统一呈现。模块级单例避免 toast 上下文渗透到每个调用点。
 */

export type ToastKind = "success" | "danger";

/** 轻提示上的可选动作(如更新就绪后的"重启更新")。 */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
  /** 单条提示的展示时长;缺省用全局 2 秒。 */
  durationMs?: number;
}

export interface ToastInput {
  kind: ToastKind;
  message: string;
  action?: ToastAction;
  durationMs?: number;
}

type Listener = () => void;

let nextId = 1;
let current: ToastMessage | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 显示一条瞬态提示;新的提示替换仍在显示的旧提示。 */
export function notify(input: ToastInput): void {
  current = {
    id: nextId,
    kind: input.kind,
    message: input.message,
    action: input.action,
    durationMs: input.durationMs,
  };
  nextId += 1;
  emit();
}

/** 清除当前提示(自动消失或被关闭时调用)。 */
export function dismissToast(): void {
  if (current === null) return;
  current = null;
  emit();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ToastMessage | null {
  return current;
}

export function useToastMessage(): ToastMessage | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
