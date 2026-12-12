import type { ReactElement } from 'react';
import type { ChannelListResponse } from '@chatlab/contracts';
import { Badge } from '../../components/Badge';
import { EmptyState } from '../../components/EmptyState';
import type { EmptyAction } from '../../components/EmptyState';
import { LockIcon } from '../../components/LockIcon';
import { navigate } from '../../router';
import { shellStrings } from './strings';

type Channel = ChannelListResponse['items'][number];

type ChannelListProps = Readonly<{
  serverId: string;
  channels: readonly Channel[];
  selectedId: string | undefined;
  /** Shown in the empty state when the caller may create channels. */
  createAction: EmptyAction | undefined;
}>;

function ChannelItem({
  serverId,
  channel,
  isSelected,
}: Readonly<{ serverId: string; channel: Channel; isSelected: boolean }>): ReactElement {
  const path = `/s/${encodeURIComponent(serverId)}/c/${encodeURIComponent(channel.id)}`;
  return (
    <li>
      <a
        href={path}
        className="channel-item"
        data-unread={channel.unreadCount > 0}
        aria-current={isSelected ? 'page' : undefined}
        onClick={(event) => {
          event.preventDefault();
          navigate(path);
        }}
      >
        {channel.visibility === 'private' ? <LockIcon /> : <span aria-hidden="true">#</span>}
        <span className="channel-name">{channel.name}</span>
        {channel.unreadCount > 0 ? (
          <Badge count={channel.unreadCount} noun={shellStrings.unread} />
        ) : null}
      </a>
    </li>
  );
}

/** One list in `channel.list` order; only the lock tells private from public. */
export function ChannelList({
  serverId,
  channels,
  selectedId,
  createAction,
}: ChannelListProps): ReactElement {
  if (channels.length === 0) {
    return (
      <EmptyState
        message={createAction === undefined ? shellStrings.noChannels : shellStrings.noChannelsYet}
        actions={createAction === undefined ? [] : [createAction]}
      />
    );
  }
  return (
    <ul className="channel-list" aria-label={shellStrings.channelList}>
      {channels.map((channel) => (
        <ChannelItem
          key={channel.id}
          serverId={serverId}
          channel={channel}
          isSelected={channel.id === selectedId}
        />
      ))}
    </ul>
  );
}
