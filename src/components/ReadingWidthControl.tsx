import type { ReadingWidth } from "../features/settings/readingWidth";

const OPTIONS: ReadonlyArray<{ id: ReadingWidth; label: string }> = [
  { id: "comfortable", label: "舒适" },
  { id: "wide", label: "较宽" },
  { id: "full", label: "全宽" },
];

interface ReadingWidthControlProps {
  value: ReadingWidth;
  onChange: (width: ReadingWidth) => void;
}

/** 标题区的 Markdown 阅读宽度切换：原生按钮组，当前档位以 aria-pressed 表达。 */
export function ReadingWidthControl({ value, onChange }: ReadingWidthControlProps) {
  return (
    <div className="reading-width-control" role="group" aria-label="阅读宽度">
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          className="reading-width-option"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default ReadingWidthControl;
