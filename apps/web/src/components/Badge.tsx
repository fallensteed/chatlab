import type { ReactElement } from 'react';

const MAX_SHOWN = 99;

/** Count pill; above 99 it reads "99+"; `noun` gives the spoken text, for example "unread". */
export function Badge({ count, noun }: Readonly<{ count: number; noun: string }>): ReactElement {
  return (
    <span className="badge">
      {count > MAX_SHOWN ? `${String(MAX_SHOWN)}+` : count}
      <span className="visually-hidden"> {noun}</span>
    </span>
  );
}
