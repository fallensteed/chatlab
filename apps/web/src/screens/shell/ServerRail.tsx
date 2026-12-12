import type { ReactElement } from 'react';
import type { ServerSummary } from '../../api';
import { Avatar } from '../../components/Avatar';
import { ErrorState } from '../../components/ErrorState';
import { Menu } from '../../components/Menu';
import { Skeleton } from '../../components/Skeleton';
import { navigate } from '../../router';
import { strings } from '../../strings';
import type { Loaded } from '../../use-load';
import { serverStrings } from '../servers/strings';

export type AddServerAction = 'create' | 'directory' | 'join';

type ServerRailProps = Readonly<{
  servers: Loaded<readonly ServerSummary[]>;
  selectedId: string | undefined;
  onAdd: (action: AddServerAction) => void;
  onRetry: () => void;
}>;

function ServerButtons({
  servers,
  selectedId,
}: Readonly<{ servers: readonly ServerSummary[]; selectedId: string | undefined }>): ReactElement {
  return (
    <ul className="rail-list">
      {servers.map((server) => (
        <li key={server.id}>
          <button
            type="button"
            className="rail-button"
            aria-label={server.name}
            aria-current={server.id === selectedId ? 'page' : undefined}
            onClick={() => {
              navigate(`/s/${encodeURIComponent(server.id)}`);
            }}
          >
            <Avatar name={server.name} />
          </button>
        </li>
      ))}
    </ul>
  );
}

const ADD_ITEMS: readonly Readonly<{ action: AddServerAction; label: string }>[] = [
  { action: 'create', label: serverStrings.createServer },
  { action: 'directory', label: serverStrings.browseDirectory },
  { action: 'join', label: serverStrings.joinWithInvite },
];

function RailBody({ servers, selectedId, onRetry }: Omit<ServerRailProps, 'onAdd'>): ReactElement {
  if (servers.status === 'loading') return <Skeleton label={serverStrings.loadingServers} />;
  if (servers.status === 'error') {
    return (
      <ErrorState
        message={serverStrings.loadServersFailed}
        requestId={servers.requestId}
        onRetry={onRetry}
      />
    );
  }
  return <ServerButtons servers={servers.data} selectedId={selectedId} />;
}

/** The `nav` of servers: one button each, then the "Add server" menu. */
export function ServerRail({ servers, selectedId, onAdd, onRetry }: ServerRailProps): ReactElement {
  const items = ADD_ITEMS.map(({ action, label }) => ({
    label,
    onSelect: () => {
      onAdd(action);
    },
  }));
  return (
    <nav aria-label={strings.serversNav} className="shell-rail">
      <RailBody servers={servers} selectedId={selectedId} onRetry={onRetry} />
      <Menu label={serverStrings.addServer} glyph="+" items={items} />
    </nav>
  );
}
