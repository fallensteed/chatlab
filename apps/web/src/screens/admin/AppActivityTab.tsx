import type { ReactElement } from 'react';
import { fetchAppAudit } from '../../api';
import { AuditTable } from '../../components/AuditTable';
import { usePagedLoad } from '../../use-paged-load';
import { neverStale } from './no-signal';
import { appActivityStrings as text } from './strings';

/** The app-wide activity log, newest first; targets are ids, never names. */
export function AppActivityTab({ userId }: Readonly<{ userId: string }>): ReactElement {
  const list = usePagedLoad(fetchAppAudit, 'admin:audit', neverStale);
  return (
    <AuditTable
      caption={text.caption}
      list={list}
      loadingLabel={text.loading}
      emptyMessage={text.empty}
      userId={userId}
    />
  );
}
