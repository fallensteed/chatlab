import type { ReactElement } from 'react';
import { strings } from '../strings';

/** Padlock for private channels, always read aloud as "Private channel". */
export function LockIcon(): ReactElement {
  return (
    <span className="lock">
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
        <path d="M4 7V5a4 4 0 1 1 8 0v2h1v7H3V7zm2 0h4V5a2 2 0 1 0-4 0z" />
      </svg>
      <span className="visually-hidden">{strings.privateChannel}</span>
    </span>
  );
}
