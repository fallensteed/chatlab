import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';

export type MenuItem = Readonly<{ label: string; onSelect: () => void }>;

type MenuProps = Readonly<{
  /** Accessible name of the trigger button. */
  label: string;
  /** Visible text of the trigger when it differs from the label (for example a plus sign). */
  glyph?: string;
  items: readonly MenuItem[];
}>;

const ITEM = '[role="menuitem"]';
const KEY_STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

type MenuParts = Readonly<{
  root: RefObject<HTMLElement | null>;
  trigger: RefObject<HTMLElement | null>;
  close: () => void;
}>;

/** Focuses the first item on open; Escape, arrows and an outside pointer-down are handled while open. */
function useOpenMenu(isOpen: boolean, parts: MenuParts): void {
  const { root, trigger, close } = parts;
  useEffect(() => {
    if (!isOpen) return;
    root.current?.querySelector<HTMLElement>(ITEM)?.focus();
    const onKey = (event: globalThis.KeyboardEvent): void => {
      handleMenuKey(event, root.current, trigger.current, close);
    };
    document.addEventListener('keydown', onKey);
    const closeOnOutside = (event: MouseEvent): void => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close();
    };
    document.addEventListener('mousedown', closeOnOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', closeOnOutside);
    };
  }, [isOpen, root, trigger, close]);
}

function moveFocus(root: HTMLElement | null, step: number): void {
  const entries = Array.from(root?.querySelectorAll<HTMLElement>(ITEM) ?? []);
  const next = entries.findIndex((entry) => entry === document.activeElement) + step;
  entries.at(next % entries.length)?.focus();
}

type MenuTriggerProps = Readonly<{
  ref: RefObject<HTMLButtonElement | null>;
  label: string;
  glyph: string | undefined;
  isOpen: boolean;
  onToggle: () => void;
}>;

function MenuTrigger({ ref, label, glyph, isOpen, onToggle }: MenuTriggerProps): ReactElement {
  return (
    <button
      ref={ref}
      type="button"
      className="button button-quiet"
      aria-haspopup="menu"
      aria-expanded={isOpen}
      aria-label={glyph === undefined ? undefined : label}
      onClick={onToggle}
    >
      {glyph ?? label}
    </button>
  );
}

function handleMenuKey(
  event: Pick<globalThis.KeyboardEvent, 'key' | 'preventDefault'>,
  root: HTMLElement | null,
  trigger: HTMLElement | null,
  close: () => void,
): void {
  const step = KEY_STEPS[event.key];
  if (event.key === 'Escape') {
    close();
    trigger?.focus();
  } else if (step !== undefined) {
    event.preventDefault();
    moveFocus(root, step);
  }
}

/** Action menu: a real button opens a list; arrow keys move, Escape closes, a pick closes. */
export function Menu({ label, glyph, items }: MenuProps): ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setIsOpen(false);
  }, []);
  useOpenMenu(isOpen, { root, trigger, close });

  return (
    <div className="menu" ref={root}>
      <MenuTrigger
        ref={trigger}
        label={label}
        glyph={glyph}
        isOpen={isOpen}
        onToggle={() => {
          setIsOpen((open) => !open);
        }}
      />
      {isOpen ? (
        <MenuList
          label={label}
          items={items}
          onPick={(item) => {
            close();
            trigger.current?.focus();
            item.onSelect();
          }}
        />
      ) : null}
    </div>
  );
}

type MenuListProps = Readonly<{
  label: string;
  items: readonly MenuItem[];
  onPick: (item: MenuItem) => void;
}>;

function MenuList({ label, items, onPick }: MenuListProps): ReactElement {
  return (
    <ul role="menu" aria-label={label} className="menu-list">
      {items.map((item) => (
        <li key={item.label} role="none">
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              onPick(item);
            }}
          >
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
