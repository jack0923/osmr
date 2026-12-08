// Document state machine: readonly by default, explicit edit sessions,
// explicit saves, conflict handling, and debounced preview rendering.

import { useCallback, useEffect, useRef, useState } from "react";
import * as commands from "../../api/commands";
import { errorCode, errorMessage } from "../../lib/errors";
import type { DocumentContent } from "../../types/ipc";

export type DocumentMode = "readonly" | "editing";

export interface ConflictInfo {
  code: string;
  message: string;
}

export interface DocumentState {
  document: DocumentContent | null;
  mode: DocumentMode;
  editorText: string;
  baselineText: string;
  html: string;
  sessionId: string | null;
  isSaving: boolean;
  conflict: ConflictInfo | null;
  loading: boolean;
  error: string | null;
}

export interface UseDocumentResult extends DocumentState {
  isDirty: boolean;
  previewDegraded: boolean;
  /** 成功时返回打开的文档(供现场快照记录哈希),失败返回 null。 */
  openFile: (path: string) => Promise<DocumentContent | null>;
  enterEdit: () => Promise<boolean>;
  changeText: (text: string) => void;
  save: () => Promise<boolean>;
  exitEdit: (discard: boolean) => Promise<void>;
  reloadFromDisk: () => Promise<boolean>;
  dismissConflict: () => void;
  close: () => Promise<void>;
  clearError: () => void;
}

const PREVIEW_DEBOUNCE_MS = 300;
const PREVIEW_DEGRADED_THRESHOLD = 5 * 1024 * 1024;

const INITIAL_STATE: DocumentState = {
  document: null,
  mode: "readonly",
  editorText: "",
  baselineText: "",
  html: "",
  sessionId: null,
  isSaving: false,
  conflict: null,
  loading: false,
  error: null,
};

export function useDocument(): UseDocumentResult {
  const [state, setState] = useState<DocumentState>(INITIAL_STATE);
  const stateRef = useRef<DocumentState>(state);
  stateRef.current = state;

  const endSession = useCallback(async (sessionId: string | null) => {
    if (!sessionId) return;
    try {
      await commands.endEdit(sessionId);
    } catch {
      // `end_edit` is idempotent; ignore unknown/expired sessions.
    }
  }, []);

  const openFile = useCallback(
    async (path: string): Promise<DocumentContent | null> => {
      const previous = stateRef.current;
      await endSession(previous.sessionId);
      setState((prev) => ({
        ...prev,
        loading: true,
        error: null,
        conflict: null,
      }));
      try {
        const doc = await commands.readDocument(path);
        // YAML documents are not routed through the Markdown renderer; the
        // view renders the raw text itself.
        const rendered =
          doc.kind === "yaml"
            ? { html: "" }
            : await commands.renderMarkdown(doc.path, doc.content);
        setState({
          document: doc,
          mode: "readonly",
          editorText: doc.content,
          baselineText: doc.content,
          html: rendered.html,
          sessionId: null,
          isSaving: false,
          conflict: null,
          loading: false,
          error: null,
        });
        return doc;
      } catch (reason) {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: errorMessage(reason),
        }));
        return null;
      }
    },
    [endSession],
  );

  const enterEdit = useCallback(async (): Promise<boolean> => {
    const current = stateRef.current;
    if (!current.document) return false;
    if (current.document.kind === "yaml") {
      setState((prev) => ({
        ...prev,
        error: "YAML 配置为只读文档，不提供编辑。",
      }));
      return false;
    }
    try {
      const session = await commands.beginEdit(
        current.document.path,
        current.document.hash,
      );
      setState((prev) =>
        prev.document
          ? {
              ...prev,
              mode: "editing",
              sessionId: session.sessionId,
              editorText: prev.document.content,
              baselineText: prev.document.content,
              conflict: null,
              error: null,
            }
          : prev,
      );
      return true;
    } catch (reason) {
      const code = errorCode(reason);
      setState((prev) => ({
        ...prev,
        error: errorMessage(reason),
        conflict:
          code === "CONFLICT" ? { code, message: errorMessage(reason) } : prev.conflict,
      }));
      return false;
    }
  }, []);

  const changeText = useCallback((text: string) => {
    setState((prev) =>
      prev.mode === "editing" ? { ...prev, editorText: text } : prev,
    );
  }, []);

  const save = useCallback(async (): Promise<boolean> => {
    const snapshot = stateRef.current;
    if (!snapshot.document || !snapshot.sessionId) {
      setState((prev) => ({
        ...prev,
        error: "当前文档处于只读模式，保存被系统拒绝。",
      }));
      return false;
    }
    setState((prev) => ({ ...prev, isSaving: true, error: null }));
    try {
      const result = await commands.saveDocument(
        snapshot.sessionId,
        snapshot.editorText,
      );
      setState((prev) =>
        prev.document
          ? {
              ...prev,
              isSaving: false,
              baselineText: snapshot.editorText,
              document: {
                ...prev.document,
                content: snapshot.editorText,
                hash: result.hash,
                sizeBytes: result.sizeBytes,
              },
              conflict: null,
            }
          : prev,
      );
      return true;
    } catch (reason) {
      const code = errorCode(reason);
      setState((prev) => ({
        ...prev,
        isSaving: false,
        error: code === "CONFLICT" ? null : errorMessage(reason),
        conflict:
          code === "CONFLICT" ? { code, message: errorMessage(reason) } : prev.conflict,
      }));
      return false;
    }
  }, []);

  const exitEdit = useCallback(
    async (discard: boolean): Promise<void> => {
      const snapshot = stateRef.current;
      if (!snapshot.document) return;
      await endSession(snapshot.sessionId);

      let html = snapshot.html;
      if (snapshot.mode === "editing") {
        try {
          const rendered = await commands.renderMarkdown(
            snapshot.document.path,
            snapshot.document.content,
          );
          html = rendered.html;
        } catch {
          // Keep the last rendered preview if re-rendering fails.
        }
      }

      setState((prev) =>
        prev.document
          ? {
              ...prev,
              mode: "readonly",
              sessionId: null,
              editorText: prev.document.content,
              baselineText: prev.document.content,
              html,
              conflict: null,
              error: discard ? null : prev.error,
            }
          : prev,
      );
    },
    [endSession],
  );

  const reloadFromDisk = useCallback(async (): Promise<boolean> => {
    const snapshot = stateRef.current;
    if (!snapshot.document) return false;
    try {
      const doc = await commands.readDocument(snapshot.document.path);
      const rendered =
        doc.kind === "yaml"
          ? { html: "" }
          : await commands.renderMarkdown(doc.path, doc.content);
      let sessionId: string | null = null;
      if (snapshot.mode === "editing") {
        await endSession(snapshot.sessionId);
        const session = await commands.beginEdit(doc.path, doc.hash);
        sessionId = session.sessionId;
      }
      setState({
        document: doc,
        mode: snapshot.mode,
        editorText: doc.content,
        baselineText: doc.content,
        html: rendered.html,
        sessionId,
        isSaving: false,
        conflict: null,
        loading: false,
        error: null,
      });
      return true;
    } catch (reason) {
      setState((prev) => ({
        ...prev,
        isSaving: false,
        error: errorMessage(reason),
        conflict: null,
      }));
      return false;
    }
  }, [endSession]);

  const dismissConflict = useCallback(() => {
    setState((prev) => ({ ...prev, conflict: null }));
  }, []);

  const close = useCallback(async (): Promise<void> => {
    const snapshot = stateRef.current;
    await endSession(snapshot.sessionId);
    setState(INITIAL_STATE);
  }, [endSession]);

  const clearError = useCallback(() => {
    setState((prev) => ({ ...prev, error: null }));
  }, []);

  // Debounced preview rendering while editing (FR-015, FR-021).
  useEffect(() => {
    if (state.mode !== "editing" || !state.document) return;
    const path = state.document.path;
    const text = state.editorText;
    const timer = setTimeout(() => {
      commands
        .renderMarkdown(path, text)
        .then((rendered) => {
          setState((prev) =>
            prev.document && prev.mode === "editing" && prev.editorText === text
              ? { ...prev, html: rendered.html }
              : prev,
          );
        })
        .catch(() => {
          // Preview failures degrade gracefully; the editor keeps working.
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [state.mode, state.editorText, state.document]);

  const isDirty = state.mode === "editing" && state.editorText !== state.baselineText;
  const previewDegraded = state.editorText.length > PREVIEW_DEGRADED_THRESHOLD;

  return {
    ...state,
    isDirty,
    previewDegraded,
    openFile,
    enterEdit,
    changeText,
    save,
    exitEdit,
    reloadFromDisk,
    dismissConflict,
    close,
    clearError,
  };
}
