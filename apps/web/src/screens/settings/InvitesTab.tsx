import { useState } from 'react';
import type { ReactElement } from 'react';
import type { InviteView } from '@chatlab/contracts';
import { fetchInvites, revokeInvite } from '../../api';
import { Button } from '../../components/Button';
import { DataTable } from '../../components/DataTable';
import type { Column } from '../../components/DataTable';
import { formatTime } from '../../format-time';
import { onMembersStale } from '../../realtime/lists-stale-signal';
import { usePagedLoad } from '../../use-paged-load';
import { InviteCreateDialog } from './InviteCreateDialog';
import { useRowActions } from './use-row-actions';
import { inviteTabStrings as text } from './strings';

type InvitesTabProps = Readonly<{
  serverId: string;
  userId: string;
  /** Owners and admins revoke any invite; moderators only their own. */
  canRevokeAny: boolean;
}>;

function inviteColumns(
  { userId, canRevokeAny }: Pick<InvitesTabProps, 'userId' | 'canRevokeAny'>,
  onRevoke: (invite: InviteView) => void,
): readonly Column<InviteView>[] {
  const canRevoke = (invite: InviteView): boolean =>
    invite.state === 'active' && (canRevokeAny || invite.createdBy === userId);
  return [
    { header: text.codeColumn, cell: (invite) => invite.codeHint },
    { header: text.stateColumn, cell: (invite) => text.states[invite.state] },
    { header: text.usesColumn, cell: (invite) => text.uses(invite.uses, invite.maxUses) },
    { header: text.expiresColumn, cell: (invite) => formatTime(invite.expiresAt) },
    {
      header: text.creatorColumn,
      cell: (invite) => (invite.createdBy === userId ? text.you : invite.createdBy),
    },
    {
      header: text.actionsColumn,
      cell: (invite) =>
        canRevoke(invite) ? (
          <Button
            aria-label={text.revokeInvite(invite.codeHint)}
            onClick={() => {
              onRevoke(invite);
            }}
          >
            {text.revoke}
          </Button>
        ) : null,
    },
  ];
}

/** Invites with their state and limits, Revoke where allowed and Create invite above. */
export function InvitesTab({ serverId, userId, canRevokeAny }: InvitesTabProps): ReactElement {
  const list = usePagedLoad(
    (cursor) => fetchInvites(serverId, cursor),
    `invites:${serverId}`,
    onMembersStale,
  );
  const { toast, runDirect } = useRowActions(list.reload);
  const [isCreating, setIsCreating] = useState(false);
  const openCreate = (): void => {
    setIsCreating(true);
  };
  const closeCreate = (): void => {
    setIsCreating(false);
  };
  return (
    <>
      <Button variant="primary" onClick={openCreate}>
        {text.create}
      </Button>
      <DataTable
        caption={text.caption}
        columns={inviteColumns({ userId, canRevokeAny }, (invite) => {
          runDirect(() => revokeInvite(serverId, invite.id));
        })}
        rowKey={(invite) => invite.id}
        list={list}
        loadingLabel={text.loading}
        emptyMessage={text.empty}
      />
      {isCreating ? (
        <InviteCreateDialog serverId={serverId} onCreated={list.reload} onClose={closeCreate} />
      ) : null}
      {toast}
    </>
  );
}
