import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { fetchChannels } from '../../api';
import type { ServerSummary } from '../../api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { Menu } from '../../components/Menu';
import type { MenuItem } from '../../components/Menu';
import { Skeleton } from '../../components/Skeleton';
import { onListsStale } from '../../realtime/lists-stale-signal';
import { useShellRealtime } from './use-shell-realtime';
import { navigate, redirect } from '../../router';
import { strings } from '../../strings';
import { useLoad } from '../../use-load';
import type { Loaded } from '../../use-load';
import type { ChannelListResponse } from '@chatlab/contracts';
import { InvitePeopleDialog } from '../servers/InvitePeopleDialog';
import { LeaveServerDialog } from '../servers/LeaveServerDialog';
import { serverStrings } from '../servers/strings';
import { ChannelList } from './ChannelList';
import { CreateChannelDialog } from './CreateChannelDialog';
import { canInvite, canManageServer } from './roles';
import { shellStrings } from './strings';

type PaneDialog = 'addChannel' | 'invite' | 'leave' | null;

type ChannelPaneProps = Readonly<{
  server: ServerSummary;
  userId: string;
  channelId: string | undefined;
  /** True on the server route, where no channel in the address means "open the first one". */
  shouldOpenFirstChannel: boolean;
  onLeft: () => void;
}>;

function menuItemsFor(server: ServerSummary, open: (dialog: PaneDialog) => void): MenuItem[] {
  const items: MenuItem[] = [];
  if (canManageServer(server.myRole)) {
    items.push({
      label: serverStrings.serverSettings,
      onSelect: () => {
        navigate(`/s/${encodeURIComponent(server.id)}/settings`);
      },
    });
  }
  if (canInvite(server.myRole)) {
    items.push({
      label: serverStrings.invitePeople,
      onSelect: () => {
        open('invite');
      },
    });
  }
  items.push({
    label: serverStrings.leaveServer,
    onSelect: () => {
      open('leave');
    },
  });
  return items;
}

type ChannelBodyProps = Readonly<{
  state: Loaded<ChannelListResponse>;
  server: ServerSummary;
  channelId: string | undefined;
  onOpen: (dialog: PaneDialog) => void;
  onRetry: () => void;
}>;

function ChannelBody({
  state,
  server,
  channelId,
  onOpen,
  onRetry,
}: ChannelBodyProps): ReactElement {
  if (state.status === 'loading') return <Skeleton label={shellStrings.channelsLoading} />;
  if (state.status === 'error') {
    return (
      <ErrorState
        message={shellStrings.loadChannelsFailed}
        requestId={state.requestId}
        onRetry={onRetry}
      />
    );
  }
  const createAction = canManageServer(server.myRole)
    ? {
        label: shellStrings.createFirstChannel,
        onClick: () => {
          onOpen('addChannel');
        },
      }
    : undefined;
  return (
    <ChannelList
      serverId={server.id}
      channels={state.data.items}
      selectedId={channelId}
      createAction={createAction}
    />
  );
}

type PaneDialogsProps = Readonly<{
  dialog: PaneDialog;
  server: ServerSummary;
  onCreated: (channelId: string) => void;
  onLeft: () => void;
  onClose: () => void;
}>;

function PaneDialogs({
  dialog,
  server,
  onCreated,
  onLeft,
  onClose,
}: PaneDialogsProps): ReactElement | null {
  if (dialog === 'addChannel') {
    return (
      <CreateChannelDialog
        serverId={server.id}
        onClose={onClose}
        onCreated={(channel) => {
          onCreated(channel.id);
        }}
      />
    );
  }
  if (dialog === 'invite') return <InvitePeopleDialog serverId={server.id} onClose={onClose} />;
  if (dialog === 'leave')
    return <LeaveServerDialog server={server} onLeft={onLeft} onClose={onClose} />;
  return null;
}

/** Sends the address to the first channel when the server route names none. */
function useOpenFirstChannel(
  serverId: string,
  state: Loaded<ChannelListResponse>,
  isWanted: boolean,
): void {
  const firstChannelId = state.status === 'ready' ? state.data.items[0]?.id : undefined;
  useEffect(() => {
    if (isWanted && firstChannelId !== undefined) {
      redirect(`/s/${encodeURIComponent(serverId)}/c/${encodeURIComponent(firstChannelId)}`);
    }
  }, [isWanted, firstChannelId, serverId]);
}

type ChannelHeaderProps = Readonly<{
  server: ServerSummary;
  onOpen: (dialog: PaneDialog) => void;
}>;

function ChannelHeader({ server, onOpen }: ChannelHeaderProps): ReactElement {
  const canAdd = canManageServer(server.myRole);
  return (
    <div className="channel-header">
      <Menu label={server.name} items={menuItemsFor(server, onOpen)} />
      {canAdd ? (
        <Button
          onClick={() => {
            onOpen('addChannel');
          }}
        >
          {shellStrings.addChannel}
        </Button>
      ) : null}
    </div>
  );
}

/** The channel list of one server with its header menu, loading, empty and error states. */
export function ChannelPane({
  server,
  userId,
  channelId,
  shouldOpenFirstChannel,
  onLeft,
}: ChannelPaneProps): ReactElement {
  const { state, reload } = useLoad(() => fetchChannels(server.id), `channels:${server.id}`);
  const [dialog, setDialog] = useState<PaneDialog>(null);
  useEffect(() => onListsStale(reload), [reload]);
  const channelIds = state.status === 'ready' ? state.data.items.map((item) => item.id) : [];
  useShellRealtime({ userId, serverId: server.id, channelId, channelIds });
  useOpenFirstChannel(server.id, state, shouldOpenFirstChannel && channelId === undefined);
  const close = (): void => {
    setDialog(null);
  };
  return (
    <nav aria-label={strings.channelsNav} className="shell-channels">
      <ChannelHeader server={server} onOpen={setDialog} />
      <ChannelBody
        state={state}
        server={server}
        channelId={channelId}
        onOpen={setDialog}
        onRetry={reload}
      />
      <PaneDialogs
        dialog={dialog}
        server={server}
        onLeft={onLeft}
        onClose={close}
        onCreated={(createdId) => {
          close();
          reload();
          navigate(`/s/${encodeURIComponent(server.id)}/c/${encodeURIComponent(createdId)}`);
        }}
      />
    </nav>
  );
}
