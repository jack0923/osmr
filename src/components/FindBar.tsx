import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button, Input } from "@/components/ui";

interface FindBarProps {
  query: string;
  matchCount: number;
  highlightedCount: number;
  activeIndex: number;
  scopeLabel: string;
  onQueryChange: (value: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}

/** In-document find UI (FR-024 ~ FR-028). */
export function FindBar({
  query,
  matchCount,
  highlightedCount,
  activeIndex,
  scopeLabel,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}: FindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const hasQuery = query.trim().length > 0;
  const capped = matchCount > highlightedCount;
  const status = !hasQuery
    ? "输入关键词"
    : matchCount === 0
      ? "无结果"
      : `${activeIndex >= 0 ? activeIndex + 1 : 1} / ${matchCount}`;

  return (
    <div
      className="find-bar"
      role="search"
      aria-label={`文档内查找（作用域：${scopeLabel}）`}
    >
      <Input
        ref={inputRef}
        size="find"
        type="search"
        value={query}
        placeholder={`在${scopeLabel}中查找`}
        aria-label="查找关键词"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (event.shiftKey) onPrevious();
            else onNext();
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      />
      <span className="find-status" aria-live="polite">
        {status}
      </span>
      {capped ? (
        <span className="find-cap" title="静态高亮数量上限">
          已高亮 {highlightedCount} / 总数 {matchCount}
        </span>
      ) : null}
      <span className="find-scope" title="查找作用域">
        {scopeLabel}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onPrevious}
        disabled={matchCount === 0}
        aria-label="上一个匹配"
        title="上一个匹配（Shift+Enter）"
      >
        <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onNext}
        disabled={matchCount === 0}
        aria-label="下一个匹配"
        title="下一个匹配（Enter）"
      >
        <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onClose}
        aria-label="关闭查找"
        title="关闭查找（Esc）"
      >
        <X size={16} strokeWidth={1.5} aria-hidden="true" />
      </Button>
    </div>
  );
}

export default FindBar;
