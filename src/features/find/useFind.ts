// Find session state shared by the find bar, the rendered view, and the
// CodeMirror editor. Counts are reported by whichever view owns the text.

import { useCallback, useState } from "react";
import { nextMatchIndex, previousMatchIndex } from "../../lib/find";

export interface FindState {
  isOpen: boolean;
  query: string;
  activeIndex: number;
  matchCount: number;
  highlightedCount: number;
}

export interface UseFindResult extends FindState {
  open: () => void;
  close: () => void;
  reset: () => void;
  setQuery: (query: string) => void;
  next: () => void;
  previous: () => void;
  reportResults: (matchCount: number, highlightedCount: number) => void;
}

const CLOSED_STATE: FindState = {
  isOpen: false,
  query: "",
  activeIndex: -1,
  matchCount: 0,
  highlightedCount: 0,
};

export function useFind(): UseFindResult {
  const [state, setState] = useState<FindState>(CLOSED_STATE);

  const open = useCallback(() => {
    setState((previous) => ({ ...previous, isOpen: true }));
  }, []);

  const close = useCallback(() => {
    setState(CLOSED_STATE);
  }, []);

  const reset = close;

  const setQuery = useCallback((query: string) => {
    setState((previous) => ({
      ...previous,
      query,
      activeIndex: -1,
      matchCount: 0,
      highlightedCount: 0,
    }));
  }, []);

  const next = useCallback(() => {
    setState((previous) => ({
      ...previous,
      activeIndex: nextMatchIndex(previous.activeIndex, previous.matchCount),
    }));
  }, []);

  const previous = useCallback(() => {
    setState((prev) => ({
      ...prev,
      activeIndex: previousMatchIndex(prev.activeIndex, prev.matchCount),
    }));
  }, []);

  const reportResults = useCallback(
    (matchCount: number, highlightedCount: number) => {
      setState((previous) => {
        let activeIndex = previous.activeIndex;
        if (matchCount === 0) activeIndex = -1;
        else if (activeIndex < 0) activeIndex = 0;
        else if (activeIndex >= matchCount) activeIndex = matchCount - 1;

        if (
          previous.matchCount === matchCount &&
          previous.highlightedCount === highlightedCount &&
          previous.activeIndex === activeIndex
        ) {
          return previous;
        }
        return { ...previous, matchCount, highlightedCount, activeIndex };
      });
    },
    [],
  );

  return {
    ...state,
    open,
    close,
    reset,
    setQuery,
    next,
    previous,
    reportResults,
  };
}
