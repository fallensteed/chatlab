import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';

type DialogProps = Readonly<{ title: string; onClose: () => void; children: ReactNode }>;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea';
const FIELD = 'input:not([disabled]), select, textarea';

/** Moves focus into the panel on mount and back to the opener on unmount. */
function useFocusReturn(
  panel: RefObject<HTMLElement | null>,
  heading: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const opener = document.activeElement;
    const firstField = panel.current?.querySelector<HTMLElement>(FIELD);
    (firstField ?? heading.current)?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [panel, heading]);
}

/** Wraps Tab and Shift+Tab at the ends of the panel. */
function keepFocusInside(event: KeyboardEvent, panel: HTMLElement | null): void {
  const items = Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
  const position = items.findIndex((item) => item === document.activeElement);
  const isLeavingEnd = !event.shiftKey && position === items.length - 1;
  const isLeavingStart = event.shiftKey && position === 0;
  if (!isLeavingEnd && !isLeavingStart) return;
  event.preventDefault();
  items.at(isLeavingEnd ? 0 : -1)?.focus();
}

/** Modal dialog: focus moves in on open, stays inside, Escape closes, focus returns to the opener. */
export function Dialog({ title, onClose, children }: DialogProps): ReactElement {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusReturn(panel, heading);

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') onClose();
    if (event.key === 'Tab') keepFocusInside(event, panel.current);
  };

  return (
    <div className="dialog-scrim">
      <div
        ref={panel}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
