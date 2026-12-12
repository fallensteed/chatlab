import type { ReactElement } from 'react';

const MAX_INITIALS = 2;

/** Up to two capital letters from the first words of a name. */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => word !== '')
    .slice(0, MAX_INITIALS)
    .map((word) => word.slice(0, 1).toUpperCase())
    .join('');
}

/** Decorative initials circle; the name is always written beside it. */
export function Avatar({ name }: Readonly<{ name: string }>): ReactElement {
  return (
    <span className="avatar" aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}
