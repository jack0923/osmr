import { ToggleGroup, ToggleGroupItem } from "@/components/ui";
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

/** 标题区的 Markdown 阅读宽度切换：单选取值 ToggleGroup，当前档位为标准选中态。 */
export function ReadingWidthControl({ value, onChange }: ReadingWidthControlProps) {
  return (
    <ToggleGroup
      type="single"
      layout="segment"
      aria-label="阅读宽度"
      value={value}
      onValueChange={(next) => onChange((next || value) as ReadingWidth)}
    >
      {OPTIONS.map((option) => (
        <ToggleGroupItem key={option.id} value={option.id}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export default ReadingWidthControl;
