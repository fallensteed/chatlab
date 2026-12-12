import { useId, useRef } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';

export type TabItem<Id extends string> = Readonly<{ id: Id; label: string }>;

type TabsProps<Id extends string> = Readonly<{
  /** Accessible name of the tab list. */
  label: string;
  tabs: readonly TabItem<Id>[];
  selectedId: Id;
  onSelect: (id: Id) => void;
  /** The content of the selected tab. */
  children: ReactNode;
}>;

/** Index of the tab an arrow, Home or End key moves to; undefined for any other key. */
function targetIndex(key: string, current: number, count: number): number | undefined {
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current + count - 1) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

type TabButtonProps = Readonly<{
  tab: TabItem<string>;
  id: string;
  panelId: string;
  isSelected: boolean;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  buttonRef: (element: HTMLButtonElement | null) => void;
}>;

function TabButton({
  tab,
  id,
  panelId,
  isSelected,
  onSelect,
  onKeyDown,
  buttonRef,
}: TabButtonProps): ReactElement {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="tab"
      id={id}
      className="tab"
      aria-selected={isSelected}
      aria-controls={panelId}
      tabIndex={isSelected ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      {tab.label}
    </button>
  );
}

/** Arrow, Home and End keys move the selection and the focus; `focusTab` stores each button. */
function useTabKeys<Id extends string>(
  tabs: readonly TabItem<Id>[],
  onSelect: (id: Id) => void,
): Readonly<{
  focusTab: (index: number) => (element: HTMLButtonElement | null) => void;
  onKeyDown: (event: KeyboardEvent, index: number) => void;
}> {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  return {
    focusTab: (index) => (element) => {
      buttons.current[index] = element;
    },
    onKeyDown: (event, index) => {
      const next = targetIndex(event.key, index, tabs.length);
      const target = next === undefined ? undefined : tabs[next];
      if (next === undefined || target === undefined) return;
      event.preventDefault();
      onSelect(target.id);
      buttons.current[next]?.focus();
    },
  };
}

/** Tab list with one panel: arrow keys, Home and End move and select; only the selected tab is in the tab order. */
export function Tabs<Id extends string>({
  label,
  tabs,
  selectedId,
  onSelect,
  children,
}: TabsProps<Id>): ReactElement {
  const base = useId();
  const { focusTab, onKeyDown } = useTabKeys(tabs, onSelect);
  const tabId = (id: string): string => `${base}-tab-${id}`;

  return (
    <div className="tabs">
      <div role="tablist" aria-label={label} className="tab-list">
        {tabs.map((tab, index) => (
          <TabButton
            key={tab.id}
            tab={tab}
            id={tabId(tab.id)}
            panelId={`${base}-panel`}
            isSelected={tab.id === selectedId}
            onSelect={() => {
              onSelect(tab.id);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
            buttonRef={focusTab(index)}
          />
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={tabId(selectedId)}>
        {children}
      </div>
    </div>
  );
}
