import type { ReactElement } from 'react';
import { fetchServerAudit } from '../../api';
import { AuditTable } from '../../components/AuditTable';
import { onMembersStale } from '../../realtime/lists-stale-signal';
import { usePagedLoad } from '../../use-paged-load';
import { activityStrings as text } from './strings';

/** The server's activity log, newest first. */
export function ActivityTab({
  serverId,
  userId,
}: Readonly<{ serverId: string; userId: string }>): ReactElement {
  const list = usePagedLoad(
    (cursor) => fetchServerAudit(serverId, cursor),
    `audit:${serverId}`,
    onMembersStale,
  );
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
