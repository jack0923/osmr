import { ToggleGroup, ToggleGroupItem } from "@/components/ui";
import type { ThemeMode } from "../features/settings/appearance";

const OPTIONS: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: "system", label: "跟随系统" },
  { id: "light", label: "浅色" },
  { id: "dark", label: "深色" },
];

interface ThemeControlProps {
  value: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

/** 外观模式切换：跟随系统 / 浅色 / 深色，单选取值 ToggleGroup。 */
export function ThemeControl({ value, onChange }: ThemeControlProps) {
  return (
    <ToggleGroup
      type="single"
      layout="segment"
      aria-label="外观模式"
      value={value}
      onValueChange={(next) => onChange((next || value) as ThemeMode)}
    >
      {OPTIONS.map((option) => (
        <ToggleGroupItem key={option.id} value={option.id}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export default ThemeControl;
