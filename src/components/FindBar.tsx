import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import {
  Button,
  Input,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";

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
      className="flex flex-none items-center gap-2.5 border-b border-border bg-card px-4 py-2 shadow-xs"
      role="search"
      aria-label={`文档内查找（作用域：${scopeLabel}）`}
    >
      <Input
        ref={inputRef}
        type="search"
        className="w-75 max-w-full min-w-30 flex-none"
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
      <span
        className="min-w-14 font-mono text-label text-text-soft"
        aria-live="polite"
      >
        {status}
      </span>
      {capped ? (
        <span
          className="rounded-full border border-notice/25 bg-notice-soft px-2 py-0.5 text-xs whitespace-nowrap text-notice"
          title="静态高亮数量上限"
        >
          已高亮 {highlightedCount} / 总数 {matchCount}
        </span>
      ) : null}
      <span
        className="rounded-full border border-border bg-secondary px-2 py-0.5 text-xs whitespace-nowrap text-text-muted"
        title="查找作用域"
      >
        {scopeLabel}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onPrevious}
            disabled={matchCount === 0}
            aria-label="上一个匹配"
          >
            <ArrowUp aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>上一个匹配（Shift+Enter）</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onNext}
            disabled={matchCount === 0}
            aria-label="下一个匹配"
          >
            <ArrowDown aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>下一个匹配（Enter）</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="关闭查找"
          >
            <X aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>关闭查找（Esc）</TooltipContent>
      </Tooltip>
    </div>
  );
}

export default FindBar;
