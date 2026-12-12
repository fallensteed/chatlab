import { useState } from 'react';
import type { ReactElement } from 'react';
import type { MemberView } from '@chatlab/contracts';
import { fetchMembers } from '../../api';
import type { ServerSummary } from '../../api';
import { DataTable } from '../../components/DataTable';
import type { Column } from '../../components/DataTable';
import { Menu } from '../../components/Menu';
import type { MenuItem } from '../../components/Menu';
import { onMembersStale } from '../../realtime/lists-stale-signal';
import { usePagedLoad } from '../../use-paged-load';
import { LeaveServerDialog } from '../servers/LeaveServerDialog';
import { BanDialog, RemoveDialog, RoleDialog } from './MemberDialogs';
import type { Guard } from './MemberDialogs';
import { canActOn } from './member-rules';
import { useRowActions } from './use-row-actions';
import { memberStrings } from './strings';

type PendingAction = Readonly<{
  kind: 'role' | 'remove' | 'ban' | 'leave';
  member: MemberView;
}>;

type MembersTabProps = Readonly<{
  server: ServerSummary;
  userId: string;
  onLeft: () => void;
}>;

function rowMenuItems(
  member: MemberView,
  isSelf: boolean,
  callerRole: ServerSummary['myRole'],
  choose: (action: PendingAction) => void,
): readonly MenuItem[] {
  const pick = (kind: PendingAction['kind']): (() => void) => {
    return () => {
      choose({ kind, member });
    };
  };
  if (isSelf) return [{ label: memberStrings.leave, onSelect: pick('leave') }];
  if (!canActOn(callerRole, member.role)) return [];
  return [
    { label: memberStrings.changeRole, onSelect: pick('role') },
    { label: memberStrings.remove, onSelect: pick('remove') },
    { label: memberStrings.ban, onSelect: pick('ban') },
  ];
}

function memberColumns(
  userId: string,
  callerRole: ServerSummary['myRole'],
  choose: (action: PendingAction) => void,
): readonly Column<MemberView>[] {
  return [
    {
      header: memberStrings.nameColumn,
      cell: (member) =>
        member.userId === userId
          ? `${member.displayName} ${memberStrings.you}`
          : member.displayName,
    },
    { header: memberStrings.roleColumn, cell: (member) => memberStrings.roleLabels[member.role] },
    {
      header: memberStrings.actionsColumn,
      cell: (member) => {
        const items = rowMenuItems(member, member.userId === userId, callerRole, choose);
        return items.length === 0 ? null : (
          <Menu
            label={memberStrings.actionsFor(member.displayName)}
            glyph={memberStrings.menuGlyph}
            items={items}
          />
        );
      },
    },
  ];
}

type PendingDialogProps = Readonly<{
  server: ServerSummary;
  pending: PendingAction | null;
  guard: Guard;
  onDone: () => void;
  onLeft: () => void;
  onClose: () => void;
}>;

/** The dialog for the chosen row action, if any. */
function PendingDialog({
  server,
  pending,
  guard,
  onDone,
  onLeft,
  onClose,
}: PendingDialogProps): ReactElement | null {
  if (pending === null) return null;
  if (pending.kind === 'leave') {
    return <LeaveServerDialog server={server} onLeft={onLeft} onClose={onClose} />;
  }
  const props = { serverId: server.id, member: pending.member, guard, onDone, onClose };
  if (pending.kind === 'remove') return <RemoveDialog {...props} />;
  if (pending.kind === 'ban') return <BanDialog {...props} />;
  return <RoleDialog {...props} callerRole={server.myRole} />;
}

/** Members table with the row menu; the rank rule decides which rows have one. */
export function MembersTab({ server, userId, onLeft }: MembersTabProps): ReactElement {
  const list = usePagedLoad(
    (cursor) => fetchMembers(server.id, cursor),
    `members:${server.id}`,
    onMembersStale,
  );
  const { toast, guard } = useRowActions(list.reload);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const close = (): void => {
    setPending(null);
  };
  const guarded: Guard = (call) => guard(call, close);

  return (
    <>
      <DataTable
        caption={memberStrings.membersCaption}
        columns={memberColumns(userId, server.myRole, setPending)}
        rowKey={(member) => member.userId}
        list={list}
        loadingLabel={memberStrings.loadingMembers}
        emptyMessage={memberStrings.noMembers}
      />
      <PendingDialog
        server={server}
        pending={pending}
        guard={guarded}
        onDone={() => {
          close();
          list.reload();
        }}
        onLeft={onLeft}
        onClose={close}
      />
      {toast}
    </>
  );
}
