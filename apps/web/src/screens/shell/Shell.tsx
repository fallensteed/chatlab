import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { fetchServers } from '../../api';
import type { ServerSummary } from '../../api';
import { Menu } from '../../components/Menu';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { navigate, useRoute } from '../../router';
import type { Route } from '../../router';
import { strings } from '../../strings';
import { useLoad } from '../../use-load';
import type { Loaded } from '../../use-load';
import { AdminScreen } from '../admin/AdminScreen';
import { adminStrings } from '../admin/strings';
import { CreateServerDialog } from '../servers/CreateServerDialog';
import { DirectoryDialog } from '../servers/DirectoryDialog';
import { JoinInviteDialog } from '../servers/JoinInviteDialog';
import { serverStrings } from '../servers/strings';
import { SettingsScreen } from '../settings/SettingsScreen';
import { onListsStale } from '../../realtime/lists-stale-signal';
import { TimelineScreen } from '../timeline/TimelineScreen';
import { ChannelPane } from './ChannelPane';
import { ServerRail } from './ServerRail';
import type { AddServerAction } from './ServerRail';
import { shellStrings } from './strings';

type ShellProps = Readonly<{
  userId: string;
  isAppAdmin: boolean;
  displayName: string;
  signOutFailed: boolean;
  onSignOut: () => void;
}>;

const serverPath = (serverId: string): string => `/s/${encodeURIComponent(serverId)}`;

function selectedServerId(route: Route): string | undefined {
  return route.kind === 'server' || route.kind === 'settings' ? route.serverId : undefined;
}

type ServerRoute = Extract<Route, { kind: 'server' | 'settings' }>;

type ServerMainProps = Readonly<{
  userId: string;
  route: ServerRoute;
  server: ServerSummary;
  onServersChanged: () => void;
}>;

type MainProps = Readonly<{
  userId: string;
  route: Route;
  server: ServerSummary | undefined;
  list: readonly ServerSummary[] | undefined;
  onAdd: (action: AddServerAction) => void;
  onServersChanged: () => void;
}>;

function ServerMain({ userId, route, server, onServersChanged }: ServerMainProps): ReactElement {
  if (route.kind === 'settings') {
    return (
      <SettingsScreen
        userId={userId}
        server={server}
        onChanged={onServersChanged}
        onDeleted={() => {
          onServersChanged();
          navigate('/');
        }}
      />
    );
  }
  if (route.channelId === undefined) return <p>{strings.noChannelSelected}</p>;
  return (
    <TimelineScreen
      key={route.channelId}
      channelId={route.channelId}
      userId={userId}
      role={server.myRole}
    />
  );
}

function MainContent({
  userId,
  route,
  server,
  list,
  onAdd,
  onServersChanged,
}: MainProps): ReactElement {
  if (server !== undefined && (route.kind === 'server' || route.kind === 'settings')) {
    return (
      <ServerMain
        userId={userId}
        route={route}
        server={server}
        onServersChanged={onServersChanged}
      />
    );
  }
  if (list !== undefined && selectedServerId(route) !== undefined) return <LostAccess />;
  if (list?.length !== 0) return <p>{strings.noChannelSelected}</p>;
  return (
    <EmptyState
      message={serverStrings.noServers}
      actions={[
        {
          label: serverStrings.createServer,
          onClick: () => {
            onAdd('create');
          },
        },
        {
          label: serverStrings.browseDirectory,
          onClick: () => {
            onAdd('directory');
          },
        },
      ]}
    />
  );
}

type DialogsProps = Readonly<{
  action: AddServerAction | null;
  onServersChanged: () => void;
  onClose: () => void;
}>;

function AddServerDialogs({
  action,
  onServersChanged,
  onClose,
}: DialogsProps): ReactElement | null {
  const onJoined = (serverId: string): void => {
    onClose();
    onServersChanged();
    navigate(serverPath(serverId));
  };
  if (action === 'create') {
    return (
      <CreateServerDialog
        onCreated={(server) => {
          onJoined(server.id);
        }}
        onClose={onClose}
      />
    );
  }
  if (action === 'directory') return <DirectoryDialog onJoined={onJoined} onClose={onClose} />;
  if (action === 'join') return <JoinInviteDialog onJoined={onJoined} onClose={onClose} />;
  return null;
}

/** The person's name; app admins get a menu with the way to `/admin`. */
function AccountName({ displayName, isAppAdmin }: ShellProps): ReactElement {
  if (!isAppAdmin) return <span>{displayName}</span>;
  return (
    <Menu
      label={adminStrings.accountMenu}
      glyph={displayName}
      items={[
        {
          label: adminStrings.menuEntry,
          onSelect: () => {
            navigate('/admin');
          },
        },
      ]}
    />
  );
}

function ShellHeader(props: ShellProps): ReactElement {
  const { signOutFailed, onSignOut } = props;
  return (
    <header className="shell-header">
      <h1>{strings.productName}</h1>
      <AccountName {...props} />
      <Button variant="quiet" onClick={onSignOut}>
        {strings.signOut}
      </Button>
      {signOutFailed ? <p role="alert">{strings.signOutFailed}</p> : null}
    </header>
  );
}

function LostAccess(): ReactElement {
  return (
    <EmptyState
      message={shellStrings.noAccess}
      actions={[
        {
          label: shellStrings.backToServers,
          onClick: () => {
            navigate('/');
          },
        },
      ]}
    />
  );
}

type ChannelColumnProps = Readonly<{
  userId: string;
  route: Route;
  server: ServerSummary | undefined;
  onServersChanged: () => void;
}>;

function ChannelColumn({
  userId,
  route,
  server,
  onServersChanged,
}: ChannelColumnProps): ReactElement {
  if (server === undefined) {
    return (
      <nav aria-label={strings.channelsNav} className="shell-channels">
        <p>{shellStrings.chooseServer}</p>
      </nav>
    );
  }
  return (
    <ChannelPane
      key={server.id}
      userId={userId}
      server={server}
      channelId={route.kind === 'server' ? route.channelId : undefined}
      shouldOpenFirstChannel={route.kind === 'server'}
      onLeft={() => {
        onServersChanged();
        navigate('/');
      }}
    />
  );
}

/** The caller's servers, reloaded whenever the realtime socket says lists are stale. */
function useServers(): { state: Loaded<readonly ServerSummary[]>; reload: () => void } {
  const servers = useLoad(fetchServers, 'servers');
  useEffect(() => onListsStale(servers.reload), [servers.reload]);
  return servers;
}

type MainContentProps = Parameters<typeof MainContent>[0];

/** The `main` landmark around the routed content. */
function MainRegion({
  isAppAdmin,
  ...props
}: MainContentProps & Readonly<{ isAppAdmin: boolean }>): ReactElement {
  return (
    <main className="shell-main">
      {props.route.kind === 'admin' ? (
        <AdminScreen userId={props.userId} isAppAdmin={isAppAdmin} />
      ) : (
        <MainContent {...props} />
      )}
    </main>
  );
}

/** The signed-in frame: header, server rail, channel list and the main region. */
export function Shell(props: ShellProps): ReactElement {
  const route = useRoute();
  const servers = useServers();
  const reload = servers.reload;
  const [addAction, setAddAction] = useState<AddServerAction | null>(null);
  const serverId = selectedServerId(route);
  const list = servers.state.status === 'ready' ? servers.state.data : undefined;
  const server = list?.find((candidate) => candidate.id === serverId);
  const closeDialog = () => {
    setAddAction(null);
  };

  return (
    <div className="shell">
      <ShellHeader {...props} />
      <ServerRail
        servers={servers.state}
        selectedId={serverId}
        onAdd={setAddAction}
        onRetry={servers.reload}
      />
      <ChannelColumn
        userId={props.userId}
        route={route}
        server={server}
        onServersChanged={reload}
      />
      <MainRegion
        userId={props.userId}
        isAppAdmin={props.isAppAdmin}
        route={route}
        server={server}
        list={list}
        onAdd={setAddAction}
        onServersChanged={reload}
      />
      <AddServerDialogs action={addAction} onServersChanged={reload} onClose={closeDialog} />
    </div>
  );
}
