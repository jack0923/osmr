import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  Badge,
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui";
import {
  BUNDLED_FONTS,
  sameFontRef,
  type FontRef,
} from "../features/settings/appearance";
import {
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

function optionValue(option: FontOption): string {
  return `${option.ref.source}-${option.cssFamily}`;
}

function filterFontCommand(
  _value: string,
  search: string,
  keywords?: string[],
): number {
  const needle = search.trim().toLowerCase();
  if (!needle) return 1;
  return (keywords ?? []).some((keyword) =>
    keyword.toLowerCase().includes(needle),
  )
    ? 1
    : 0;
}

export function FontPicker({
  label,
  value,
  options,
  onChange,
  showCjkWarning = false,
}: FontPickerProps) {
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = findFontOption(options, value);
  const selectedLabel = selected?.label ?? fallbackLabel(value);

  const select = (option: FontOption) => {
    onChange(option.ref);
    setOpen(false);
  };

  return (
    <div className="font-picker">
      <span className="font-picker-label" id={`${label}-label`}>
        {label}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="trigger"
            size="trigger"
            aria-label={label}
            aria-expanded={open}
          >
            <span>{selectedLabel}</span>
            {selected?.bundle ? (
              <Badge variant="primary" size="xs">
                内置
              </Badge>
            ) : null}
            {showCjkWarning && selected && !selected.supportsCjk ? (
              <Badge variant="warning" size="xs">
                不含中文
              </Badge>
            ) : null}
            <span className="font-picker-chevron" aria-hidden="true">
              <ChevronDown size={12} strokeWidth={1.5} aria-hidden="true" />
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
        >
          <Command
            label={`搜索${label}`}
            filter={filterFontCommand}
            shouldFilter
          >
            <CommandInput
              ref={searchRef}
              aria-label={`搜索${label}`}
              placeholder="搜索字体…"
            />
            <CommandList label={`${label}列表`}>
              <CommandEmpty>没有匹配的字体</CommandEmpty>
              {options.map((option) => {
                const isSelected = sameFontRef(option.ref, value);
                return (
                  <CommandItem
                    key={`${option.ref.source}-${option.cssFamily}`}
                    value={optionValue(option)}
                    keywords={[option.label, option.cssFamily]}
                    current={isSelected}
                    onSelect={() => select(option)}
                  >
                    <span>{option.label}</span>
                    {option.bundle ? (
                      <Badge variant="primary" size="xs">
                        内置
                      </Badge>
                    ) : null}
                    {showCjkWarning && !option.supportsCjk ? (
                      <Badge variant="warning" size="xs">
                        不含中文
                      </Badge>
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
