import type { ReactNode } from "react";
import {
  Tabs as TabsRoot,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui";

export interface TabItem<Id extends string> {
  id: Id;
  label: string;
  content: ReactNode;
  /** 视觉就绪圆点；仅作提示，必须同时提供 badgeLabel 供读写屏播报。 */
  badge?: boolean;
  badgeLabel?: string;
}

export interface TabsProps<Id extends string> {
  tabs: readonly TabItem<Id>[];
  activeId: Id;
  onChange: (id: Id) => void;
  ariaLabel: string;
  idPrefix: string;
  orientation?: "vertical" | "horizontal";
}

/**
 * 可复用的 ARIA tabs 控件：由组件层 Radix Tabs 驱动，roving tabindex + 自动激活。
 * 只挂载当前 tab 的面板；非当前 tab 不进入 Tab 键序列。
 */
export function Tabs<Id extends string>({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  idPrefix,
  orientation = "vertical",
}: TabsProps<Id>) {
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

  if (!active) return null;

  const tabId = (id: Id) => `${idPrefix}-tab-${id}`;
  const panelId = (id: Id) => `${idPrefix}-panel-${id}`;

  return (
    <TabsRoot
      value={active.id}
      onValueChange={(value) => {
        if (value !== activeId) onChange(value as Id);
      }}
      orientation={orientation}
      layout="split"
      className="grid items-start gap-4"
    >
      <TabsList aria-label={ariaLabel} tabIndex={-1}>
        {tabs.map((tab) => {
          const selected = tab.id === active.id;
          return (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              id={tabId(tab.id)}
              aria-controls={selected ? panelId(tab.id) : undefined}
              aria-label={
                tab.badge && tab.badgeLabel
                  ? `${tab.label}，${tab.badgeLabel}`
                  : undefined
              }
              tabIndex={selected ? 0 : -1}
            >
              <span data-slot="tab-label">{tab.label}</span>
              {tab.badge ? (
                <span
                  className="size-1.5 flex-none rounded-full bg-primary"
                  data-slot="tabs-badge"
                  aria-hidden="true"
                />
              ) : null}
            </TabsTrigger>
          );
        })}
      </TabsList>
      <TabsContent
        value={active.id}
        id={panelId(active.id)}
        aria-labelledby={tabId(active.id)}
      >
        {active.content}
      </TabsContent>
    </TabsRoot>
  );
}

export default Tabs;
