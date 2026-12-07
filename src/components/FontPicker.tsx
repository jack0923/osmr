import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { ChevronDown } from "lucide-react";
import {
  BUNDLED_FONTS,
  sameFontRef,
  type FontRef,
} from "../features/settings/appearance";
import {
  filterFontOptions,
  findFontOption,
  type FontOption,
} from "../features/settings/fonts";

interface FontPickerProps {
  label: string;
  value: FontRef;
  options: readonly FontOption[];
  onChange: (ref: FontRef) => void;
  showCjkWarning?: boolean;
}

function fallbackLabel(value: FontRef): string {
  return value.source === "bundled"
    ? BUNDLED_FONTS[value.id].label
    : value.family;
}

export function FontPicker({
  label,
  value,
  options,
  onChange,
  showCjkWarning = false,
}: FontPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = findFontOption(options, value);
  const selectedLabel = selected?.label ?? fallbackLabel(value);
  const filtered = useMemo(
    () => filterFontOptions(options, query),
    [options, query],
  );
  const activeOption = filtered[activeIndex];

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    setActiveIndex((index) =>
      Math.min(index, Math.max(0, filtered.length - 1)),
    );
  }, [filtered.length]);

  const close = () => {
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  };

  const select = (option: FontOption | undefined) => {
    if (!option) return;
    onChange(option.ref);
    close();
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) =>
        filtered.length === 0 ? 0 : (index + 1) % filtered.length,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) =>
        filtered.length === 0
          ? 0
          : (index - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(activeOption);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  return (
    <div className="font-picker" ref={containerRef}>
      <span className="font-picker-label" id={`${label}-label`}>
        {label}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="font-picker-trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (open) close();
          else {
            setQuery("");
            setActiveIndex(0);
            setOpen(true);
          }
        }}
      >
        <span>{selectedLabel}</span>
        {selected?.bundle ? <span className="font-badge">内置</span> : null}
        {showCjkWarning && selected && !selected.supportsCjk ? (
          <span className="font-badge warning">不含中文</span>
        ) : null}
        <span className="font-picker-chevron" aria-hidden="true">
          <ChevronDown size={12} strokeWidth={1.5} aria-hidden="true" />
        </span>
      </button>

      {open ? (
        <div className="font-picker-popover">
          <input
            ref={searchRef}
            type="search"
            className="font-picker-search"
            aria-label={`搜索${label}`}
            placeholder="搜索字体…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onSearchKeyDown}
          />
          <ul
            ref={listRef}
            className="font-picker-list"
            role="listbox"
            aria-label={`${label}列表`}
          >
            {filtered.length === 0 ? (
              <li className="font-picker-empty">没有匹配的字体</li>
            ) : (
              filtered.map((option, index) => {
                const isSelected = sameFontRef(option.ref, value);
                return (
                  <li
                    key={`${option.ref.source}-${option.cssFamily}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`font-picker-option${
                      index === activeIndex ? " active" : ""
                    }`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => select(option)}
                  >
                    <span>{option.label}</span>
                    {option.bundle ? (
                      <span className="font-badge">内置</span>
                    ) : null}
                    {showCjkWarning && !option.supportsCjk ? (
                      <span className="font-badge warning">不含中文</span>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
