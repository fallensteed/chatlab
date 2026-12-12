import type { ReactElement } from 'react';
import { strings } from '../strings';

/** Loading placeholder region; `aria-busy` tells assistive technology content is coming. */
export function Skeleton({ label = strings.loading }: Readonly<{ label?: string }>): ReactElement {
  return (
    <div className="skeleton" role="status" aria-busy="true" aria-label={label}>
      <span className="skeleton-line skeleton-line-wide" />
      <span className="skeleton-line" />
    </div>
  );
}
