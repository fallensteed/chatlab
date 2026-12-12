import type { ReactElement } from 'react';
import { strings } from '../strings';

/** Page-level denial: says who can do this; no retry because retrying cannot help. */
export function NoPermission({ message }: Readonly<{ message: string }>): ReactElement {
  return (
    <section className="no-permission">
      <h2>{strings.noPermissionTitle}</h2>
      <p>{message}</p>
    </section>
  );
}
