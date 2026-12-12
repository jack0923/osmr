// 正文翻译编排:缓存查询 → 渐进翻译 → 原位回填,并保持阅读位置。
// DOM 写入只改 Text.data;React 只持有聚合状态,避免逐条译文触发重渲染。

import { useCallback, useEffect, useRef, useState } from "react";
import * as commands from "../../api/commands";
import { errorMessage } from "../../lib/errors";
import { notify } from "../../lib/toast";
import type { DocumentContent, TranslationLookupEntry } from "../../types/ipc";
import type { DocumentMode } from "../document/useDocument";
import {
  MAX_BATCH_ITEMS,
  collectRawTextTasks,
  collectTasks,
  groupTasksByBlock,
  normalizeText,
  uniqueTaskTexts,
} from "./tasks";

export type TranslationView = "original" | "translated";
export type TranslationPhase = "idle" | "translating" | "done" | "partial" | "error";

export interface TranslationState {
  phase: TranslationPhase;
  view: TranslationView;
  /** 已完成的唯一文本段数(缓存命中计入)。 */
  done: number;
  /** 本次会话候选文本段总数。 */
  total: number;
}

interface Session {
  /** 代次:取消、文档变化或重新开始都会使其失效。 */
  runId: number;
  path: string;
  hash: string;
  values: Map<string, string>;
  preserved: Set<string>;
  done: Set<string>;
  originals: Map<string, string>;
  total: number;
}

interface ReadingAnchor {
  element: Element;
  offset: number;
}

const INITIAL_STATE: TranslationState = {
  phase: "idle",
  view: "original",
  done: 0,
  total: 0,
};

/** 单次缓存查询的文本上限,避免一次 IPC 过大。 */
const LOOKUP_CHUNK = 100;
/** 组间并发:免费公共接口下保持克制。 */
const GROUP_CONCURRENCY = 2;

function captureAnchor(container: HTMLElement): ReadingAnchor | null {
  const containerTop = container.getBoundingClientRect().top;
  const element = Array.from(container.children).find(
    (child) => child.getBoundingClientRect().bottom > containerTop,
  );
  if (!element) return null;
  return {
    element,
    offset: element.getBoundingClientRect().top - containerTop,
  };
}

function restoreAnchor(container: HTMLElement, anchor: ReadingAnchor | null): void {
  if (!anchor || !anchor.element.isConnected) return;
  const containerTop = container.getBoundingClientRect().top;
  const delta =
    anchor.element.getBoundingClientRect().top - containerTop - anchor.offset;
  if (delta !== 0) container.scrollTop += delta;
}

/**
 * 把所有已得译文写入当前 DOM(按归一化文本匹配,允许文本节点被
 * 查找高亮等外部操作替换后重新对应)。一次同步完成并修正滚动锚点。
 */
function applyTranslations(container: HTMLElement, session: Session): void {
  if (session.values.size === 0) return;
  const anchor = captureAnchor(container);
  for (const task of collectRawTextTasks(container)) {
    const source = task.normalizedText;
    if (session.preserved.has(source)) continue;
    const translated = session.values.get(source);
    if (!translated) continue;
    task.node.data = task.rawText.replace(task.trimmedText, () => translated);
  }
  restoreAnchor(container, anchor);
}

/** 切回原文:把当前显示译文的节点换回原始文本,并修正滚动锚点。 */
function restoreOriginals(container: HTMLElement, session: Session): void {
  if (session.values.size === 0) return;
  const reverse = new Map<string, string>();
  for (const [source, translated] of session.values) {
    reverse.set(normalizeText(translated), source);
  }
  let touched = false;
  const anchor = captureAnchor(container);
  for (const task of collectRawTextTasks(container)) {
    const source = reverse.get(task.normalizedText);
    if (!source) continue;
    const original = session.originals.get(source) ?? source;
    task.node.data = task.rawText.replace(task.trimmedText, () => original);
    touched = true;
  }
  if (touched) restoreAnchor(container, anchor);
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export interface UseDocumentTranslationOptions {
  containerRef: { current: HTMLElement | null };
  document: DocumentContent | null;
  mode: DocumentMode;
  html: string;
}

export interface UseDocumentTranslationResult extends TranslationState {
  start: () => void;
  showOriginal: () => void;
  showTranslated: () => void;
}

export function useDocumentTranslation({
  containerRef,
  document: doc,
  mode,
  html,
}: UseDocumentTranslationOptions): UseDocumentTranslationResult {
  const [state, setState] = useState<TranslationState>(INITIAL_STATE);
  const sessionRef = useRef<Session | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const invalidate = useCallback(() => {
    const session = sessionRef.current;
    if (session) session.runId += 1;
    sessionRef.current = null;
    setState(INITIAL_STATE);
  }, []);

  // 文档身份或渲染结果变化时丢弃会话:正文 DOM 已被替换,旧节点不可信。
  useEffect(() => {
    invalidate();
  }, [doc?.path, doc?.hash, mode, html, invalidate]);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (session) session.runId += 1;
    },
    [],
  );

  const run = useCallback(async (session: Session, container: HTMLElement) => {
    const runId = session.runId;
    const alive = () =>
      sessionRef.current === session &&
      session.runId === runId &&
      container.isConnected &&
      docRef.current?.path === session.path &&
      docRef.current?.hash === session.hash &&
      docRef.current?.kind === "markdown" &&
      modeRef.current === "readonly";
    if (!alive()) return;

    // 已翻译成英文的原样返回值不应被当作新原文再次翻译。
    const translatedValues = new Set<string>();
    for (const value of session.values.values()) {
      translatedValues.add(normalizeText(value));
    }
    const tasks = collectTasks(container).filter(
      (task) => !translatedValues.has(task.normalizedText),
    );
    if (tasks.length === 0) {
      notify({ kind: "success", message: "没有需要翻译的内容" });
      if (alive()) {
        sessionRef.current = null;
        setState(INITIAL_STATE);
      }
      return;
    }

    session.total = Math.max(
      session.total,
      new Set(tasks.map((task) => task.normalizedText)).size,
    );
    for (const task of tasks) {
      if (!session.originals.has(task.normalizedText)) {
        session.originals.set(task.normalizedText, task.trimmedText);
      }
    }
    setState((previous) => ({
      ...previous,
      phase: "translating",
      view: "translated",
      done: session.done.size,
      total: session.total,
    }));

    // 1. 先查缓存:命中项立即显示,不产生翻译请求。
    const sources = uniqueTaskTexts(tasks);
    const pending = sources.filter((source) => !session.done.has(source));
    for (let index = 0; index < pending.length; index += LOOKUP_CHUNK) {
      if (!alive()) return;
      const chunk = pending.slice(index, index + LOOKUP_CHUNK);
      let hits: (TranslationLookupEntry | null)[] = chunk.map(() => null);
      try {
        hits = await commands.translationLookup(chunk);
      } catch {
        // 缓存是可选增强:读取失败按未命中继续翻译。
      }
      if (!alive()) return;
      hits.forEach((hit, hitIndex) => {
        const source = chunk[hitIndex];
        if (!hit || !source) return;
        if (hit.kind === "translated" && hit.text) {
          session.values.set(source, hit.text);
          session.done.add(source);
        } else if (hit.kind === "preserved") {
          session.preserved.add(source);
          session.done.add(source);
        }
      });
      applyTranslations(container, session);
      setState((previous) => ({
        ...previous,
        done: session.done.size,
        total: session.total,
      }));
    }
    if (!alive()) return;

    // 2. 剩余文本按块分组,组间并发 2,每组返回即回填。
    const remaining = tasks.filter((task) => !session.done.has(task.normalizedText));
    const groups: string[][] = [];
    for (const group of groupTasksByBlock(remaining, MAX_BATCH_ITEMS)) {
      const seen = new Set<string>();
      const texts = group
        .map((task) => task.normalizedText)
        .filter((source) => {
          if (session.done.has(source) || seen.has(source)) return false;
          seen.add(source);
          return true;
        });
      if (texts.length > 0) groups.push(texts);
    }

    let cursor = 0;
    let fatal: string | null = null;
    const worker = async () => {
      while (!fatal) {
        if (!alive()) return;
        const index = cursor;
        cursor += 1;
        if (index >= groups.length) return;
        const groupTexts = groups[index].filter((source) => !session.done.has(source));
        if (groupTexts.length === 0) continue;
        try {
          const items = await commands.translationTranslate(groupTexts);
          if (!alive()) return;
          items.forEach((item, itemIndex) => {
            const source = groupTexts[itemIndex];
            if (!source) return;
            if (item.kind === "ok" && item.text) {
              session.values.set(source, item.text);
              session.done.add(source);
            } else if (item.kind === "preserved") {
              session.preserved.add(source);
              session.done.add(source);
            }
          });
          applyTranslations(container, session);
          setState((previous) => ({
            ...previous,
            done: session.done.size,
            total: session.total,
          }));
          await nextPaint();
        } catch (reason) {
          fatal = errorMessage(reason);
        }
      }
    };
    await Promise.all(Array.from({ length: GROUP_CONCURRENCY }, () => worker()));
    if (!alive()) return;

    if (fatal) {
      setState((previous) => ({ ...previous, phase: "error" }));
      notify({ kind: "danger", message: fatal });
      return;
    }
    setState((previous) => ({
      ...previous,
      phase: session.done.size >= session.total ? "done" : "partial",
    }));
  }, []);

  const start = useCallback(() => {
    const container = containerRef.current;
    const current = docRef.current;
    if (
      !container ||
      !current ||
      current.kind !== "markdown" ||
      modeRef.current !== "readonly"
    ) {
      return;
    }
    let session = sessionRef.current;
    if (!session || session.path !== current.path || session.hash !== current.hash) {
      session = {
        runId: 0,
        path: current.path,
        hash: current.hash,
        values: new Map(),
        preserved: new Set(),
        done: new Set(),
        originals: new Map(),
        total: 0,
      };
      sessionRef.current = session;
    }
    // 再次点击「翻译」视为重新开始:使任何在途循环失效,避免重复请求。
    session.runId += 1;
    setState((previous) => ({
      ...previous,
      phase: "translating",
      view: "translated",
    }));
    void run(session, container);
  }, [containerRef, run]);

  const showOriginal = useCallback(() => {
    const container = containerRef.current;
    const session = sessionRef.current;
    if (session) {
      session.runId += 1;
      if (container) restoreOriginals(container, session);
    }
    setState((previous) => {
      if (!session) return { ...previous, view: "original" };
      const phase: TranslationPhase =
        session.total === 0
          ? "idle"
          : session.done.size >= session.total
            ? "done"
            : "partial";
      return { ...previous, view: "original", phase };
    });
  }, [containerRef]);

  const showTranslated = useCallback(() => {
    const container = containerRef.current;
    const current = docRef.current;
    const session = sessionRef.current;
    if (
      !container ||
      !current ||
      current.kind !== "markdown" ||
      modeRef.current !== "readonly"
    ) {
      return;
    }
    if (!session || session.path !== current.path || session.hash !== current.hash) {
      start();
      return;
    }
    // 先使旧循环失效,再继续未完成部分;已完成时只切换视图。
    session.runId += 1;
    applyTranslations(container, session);
    setState((previous) => ({ ...previous, view: "translated" }));
    if (session.done.size < session.total) {
      void run(session, container);
    }
  }, [containerRef, run, start]);

  return {
    ...state,
    start,
    showOriginal,
    showTranslated,
  };
}
