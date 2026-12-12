import type { ReactElement } from 'react';
import type { MemberListBannedResponse } from '@chatlab/contracts';
import { fetchBans, unbanMember } from '../../api';
import { Button } from '../../components/Button';
import { DataTable } from '../../components/DataTable';
import type { Column } from '../../components/DataTable';
import { onMembersStale } from '../../realtime/lists-stale-signal';
import { usePagedLoad } from '../../use-paged-load';
import { useRowActions } from './use-row-actions';
import { memberStrings } from './strings';

type BannedPerson = MemberListBannedResponse['items'][number];

function bannedColumns(onUnban: (person: BannedPerson) => void): readonly Column<BannedPerson>[] {
  return [
    { header: memberStrings.nameColumn, cell: (person) => person.displayName },
    {
      header: memberStrings.reasonColumn,
      cell: (person) => person.reason ?? memberStrings.noReason,
    },
    {
      header: memberStrings.actionsColumn,
      cell: (person) => (
        <Button
          aria-label={memberStrings.unbanPerson(person.displayName)}
          onClick={() => {
            onUnban(person);
          }}
        >
          {memberStrings.unban}
        </Button>
      ),
    },
  ];
}

/** Banned people with their reasons and one Unban button per row. */
export function BansTab({ serverId }: Readonly<{ serverId: string }>): ReactElement {
  const list = usePagedLoad(
    (cursor) => fetchBans(serverId, cursor),
    `bans:${serverId}`,
    onMembersStale,
  );
  const { toast, runDirect } = useRowActions(list.reload);
  return (
    <>
      <DataTable
        caption={memberStrings.bansCaption}
        columns={bannedColumns((person) => {
          runDirect(() => unbanMember(serverId, person.userId));
        })}
        rowKey={(person) => person.userId}
        list={list}
        loadingLabel={memberStrings.loadingBans}
        emptyMessage={memberStrings.noBans}
      />
      {toast}
    </>
  );
}
