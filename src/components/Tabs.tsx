import { useRef, type KeyboardEvent, type ReactNode } from "react";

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
 * 可复用的 ARIA tabs 控件：roving tabindex + 自动激活。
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
  const tabRefs = useRef(new Map<Id, HTMLButtonElement>());
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

  if (!active) return null;

  const select = (tab: TabItem<Id>) => {
    if (tab.id === activeId) return;
    onChange(tab.id);
    tabRefs.current.get(tab.id)?.focus();
  };

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const vertical = orientation !== "horizontal";
    let next: number | null = null;
    if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = tabs.length - 1;
    } else if (vertical && event.key === "ArrowDown") {
      next = index + 1;
    } else if (vertical && event.key === "ArrowUp") {
      next = index - 1;
    } else if (!vertical && event.key === "ArrowRight") {
      next = index + 1;
    } else if (!vertical && event.key === "ArrowLeft") {
      next = index - 1;
    }
    if (next === null) return;
    event.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length];
    if (target) select(target);
  };

  const tabId = (id: Id) => `${idPrefix}-tab-${id}`;
  const panelId = (id: Id) => `${idPrefix}-panel-${id}`;

  return (
    <div className={`tabs tabs--${orientation}`}>
      <div
        role="tablist"
        aria-orientation={orientation}
        aria-label={ariaLabel}
        className="tabs-list"
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === active.id;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                if (element) tabRefs.current.set(tab.id, element);
                else tabRefs.current.delete(tab.id);
              }}
              type="button"
              role="tab"
              id={tabId(tab.id)}
              className="tabs-tab"
              aria-selected={selected}
              aria-controls={selected ? panelId(tab.id) : undefined}
              aria-label={
                tab.badge && tab.badgeLabel
                  ? `${tab.label}，${tab.badgeLabel}`
                  : undefined
              }
              tabIndex={selected ? 0 : -1}
              onClick={() => select(tab)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span className="tabs-tab-label">{tab.label}</span>
              {tab.badge ? (
                <span className="tabs-badge" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={panelId(active.id)}
        aria-labelledby={tabId(active.id)}
        className="tabs-panel"
      >
        {active.content}
      </div>
    </div>
  );
}

export default Tabs;