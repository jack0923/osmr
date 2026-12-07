import { useEffect, useRef } from "react";
import { markdown } from "@codemirror/lang-markdown";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  EditorState,
  StateEffect,
  StateField,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  type DecorationSet,
} from "@codemirror/view";
import { copyText } from "../lib/clipboard";
import { MAX_STATIC_HIGHLIGHTS, findMatches } from "../lib/find";

/** 供右键菜单等处执行的编辑器命令(全部经 CodeMirror view,不直接操作 DOM)。 */
export interface EditorActions {
  hasSelection: () => boolean;
  copy: () => Promise<boolean>;
  cut: () => Promise<boolean>;
  paste: () => Promise<boolean>;
  selectAll: () => void;
  focus: () => void;
}

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  findQuery?: string;
  findActiveIndex?: number;
  onFindResults?: (matchCount: number, highlightedCount: number) => void;
  onActionsReady?: (actions: EditorActions | null) => void;
}

const setFindDecorations = StateEffect.define<DecorationSet>();

const findDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    if (transaction.docChanged) return Decoration.none;
    for (const effect of transaction.effects) {
      if (effect.is(setFindDecorations)) return effect.value;
    }
    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const baseExtensions: Extension[] = [
  lineNumbers(),
  highlightActiveLine(),
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  markdown(),
  EditorView.lineWrapping,
  findDecorationsField,
];

/** CodeMirror 6 source editor with find decorations (FR-015, FR-025). */
export function MarkdownEditor({
  value,
  onChange,
  findQuery = "",
  findActiveIndex = -1,
  onFindResults,
  onActionsReady,
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastPositionRef = useRef<string>("");
  const initialValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onFindResultsRef = useRef(onFindResults);
  const onActionsReadyRef = useRef(onActionsReady);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onFindResultsRef.current = onFindResults;
  }, [onFindResults]);

  useEffect(() => {
    onActionsReadyRef.current = onActionsReady;
  }, [onActionsReady]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const state = EditorState.create({
      doc: initialValueRef.current,
      extensions: [
        ...baseExtensions,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    onActionsReadyRef.current?.({
      hasSelection: () => !view.state.selection.main.empty,
      copy: () => {
        const { from, to } = view.state.selection.main;
        if (from === to) return Promise.resolve(false);
        return copyText(view.state.sliceDoc(from, to));
      },
      cut: () => {
        const { from, to } = view.state.selection.main;
        if (from === to) return Promise.resolve(false);
        const copied = copyText(view.state.sliceDoc(from, to));
        view.dispatch({ changes: { from, to, insert: "" } });
        view.focus();
        return copied;
      },
      paste: () => {
        return (async () => {
          try {
            const text = await navigator.clipboard.readText();
            if (text) view.dispatch(view.state.replaceSelection(text));
            view.focus();
            return true;
          } catch {
            // 剪贴板不可读时静默:菜单关闭,不打断编辑。
            return false;
          }
        })();
      },
      selectAll: () => {
        view.dispatch({
          selection: { anchor: 0, head: view.state.doc.length },
        });
        view.focus();
      },
      focus: () => view.focus(),
    });
    return () => {
      onActionsReadyRef.current?.(null);
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Reflect external value changes (e.g. reload from disk).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
  }, [value]);

  // Highlight matches and select/scroll the active one.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const text = view.state.doc.toString();
    const result = findMatches(text, findQuery);
    const ranges: Array<Range<Decoration>> = [];
    const staticCount = Math.min(result.matches.length, MAX_STATIC_HIGHLIGHTS);

    for (let index = 0; index < staticCount; index += 1) {
      const match = result.matches[index];
      ranges.push(
        Decoration.mark({
          class:
            index === findActiveIndex
              ? "cm-find-match cm-find-match-active"
              : "cm-find-match",
        }).range(match.start, match.end),
      );
    }
    if (
      findActiveIndex >= MAX_STATIC_HIGHLIGHTS &&
      findActiveIndex < result.matches.length
    ) {
      const active = result.matches[findActiveIndex];
      ranges.push(
        Decoration.mark({ class: "cm-find-match cm-find-match-active" }).range(
          active.start,
          active.end,
        ),
      );
    }

    view.dispatch({
      effects: setFindDecorations.of(Decoration.set(ranges, true)),
    });
    onFindResultsRef.current?.(result.matchCount, result.highlightedCount);

    const positionKey = `${findQuery}\u0000${findActiveIndex}`;
    if (findQuery.trim().length === 0) {
      lastPositionRef.current = "";
    } else if (
      findActiveIndex >= 0 &&
      findActiveIndex < result.matches.length &&
      lastPositionRef.current !== positionKey
    ) {
      // Only move the selection when the query or active match changes, so
      // typing does not yank the caret back to the active match.
      lastPositionRef.current = positionKey;
      const active = result.matches[findActiveIndex];
      view.dispatch({
        selection: { anchor: active.start, head: active.end },
        effects: EditorView.scrollIntoView(active.start, { y: "center" }),
      });
    }
  }, [findQuery, findActiveIndex, value]);

  return <div className="editor-host" ref={hostRef} />;
}

export default MarkdownEditor;
