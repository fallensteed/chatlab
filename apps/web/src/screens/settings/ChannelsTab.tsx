import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { ChannelListResponse } from '@chatlab/contracts';
import { fetchChannels } from '../../api';
import { DataTable } from '../../components/DataTable';
import type { Column } from '../../components/DataTable';
import { Menu } from '../../components/Menu';
import { onListsStale } from '../../realtime/lists-stale-signal';
import { useLoad } from '../../use-load';
import type { PagedList } from '../../use-paged-load';
import { ChannelTextDialog, DeleteChannelDialog } from './ChannelDialogs';
import type { Guard } from './MemberDialogs';
import { useRowActions } from './use-row-actions';
import { channelTabStrings as text } from './strings';

type Channel = ChannelListResponse['items'][number];
type PendingAction = Readonly<{ kind: 'rename' | 'topic' | 'delete'; channel: Channel }>;

function channelColumns(choose: (action: PendingAction) => void): readonly Column<Channel>[] {
  const pick = (kind: PendingAction['kind'], channel: Channel) => () => {
    choose({ kind, channel });
  };
  return [
    {
      header: text.nameColumn,
      cell: (channel) =>
        channel.visibility === 'private' ? (
          <>
            {channel.name} <span className="badge">{text.private}</span>
          </>
        ) : (
          channel.name
        ),
    },
    { header: text.topicColumn, cell: (channel) => channel.topic },
    {
      header: text.actionsColumn,
      cell: (channel) => (
        <Menu
          label={text.actionsFor(channel.name)}
          glyph={text.menuGlyph}
          items={[
            { label: text.rename, onSelect: pick('rename', channel) },
            { label: text.editTopic, onSelect: pick('topic', channel) },
            { label: text.delete, onSelect: pick('delete', channel) },
          ]}
        />
      ),
    },
  ];
}

function doNothing(): void {
  return undefined;
}

/** The unpaged channel list in the shape the shared table expects. */
function useChannelList(serverId: string): PagedList<Channel> {
  const { state, reload } = useLoad(() => fetchChannels(serverId), `channels:${serverId}`);
  useEffect(() => onListsStale(reload), [reload]);
  if (state.status !== 'ready') {
    return { state, isLoadingMore: false, hasLoadMoreFailed: false, loadMore: doNothing, reload };
  }
  const data = { items: state.data.items, hasMore: false };
  return {
    state: { status: 'ready', data },
    isLoadingMore: false,
    hasLoadMoreFailed: false,
    loadMore: doNothing,
    reload,
  };
}

type PendingDialogProps = Readonly<{
  pending: PendingAction | null;
  guard: Guard;
  onDone: () => void;
  onClose: () => void;
}>;

function PendingDialog({ pending, ...rest }: PendingDialogProps): ReactElement | null {
  if (pending === null) return null;
  const props = { ...rest, channel: pending.channel };
  if (pending.kind === 'delete') return <DeleteChannelDialog {...props} />;
  return <ChannelTextDialog {...props} kind={pending.kind === 'rename' ? 'name' : 'topic'} />;
}

/** Channels the caller can see, each with Rename, Edit topic and Delete. */
export function ChannelsTab({ serverId }: Readonly<{ serverId: string }>): ReactElement {
  const list = useChannelList(serverId);
  const { toast, guard } = useRowActions(list.reload);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const close = (): void => {
    setPending(null);
  };
  return (
    <>
      <DataTable
        caption={text.caption}
        columns={channelColumns(setPending)}
        rowKey={(channel) => channel.id}
        list={list}
        loadingLabel={text.loading}
        emptyMessage={text.empty}
      />
      <PendingDialog
        pending={pending}
        guard={(call) => guard(call, close)}
        onDone={() => {
          close();
          list.reload();
        }}
        onClose={close}
      />
      {toast}
    </>
  );
}
