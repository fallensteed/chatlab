import type { ReactElement } from 'react';
import type { ServerView } from '@chatlab/contracts';
import { fetchDirectory, joinServer } from '../../api';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Skeleton } from '../../components/Skeleton';
import { strings } from '../../strings';
import { useLoad } from '../../use-load';
import type { Loaded } from '../../use-load';
import { useSubmit } from '../../use-submit';
import { serverStrings } from './strings';

type DirectoryDialogProps = Readonly<{
  onJoined: (serverId: string) => void;
  onClose: () => void;
}>;

type ListProps = Readonly<{
  servers: readonly ServerView[];
  isBusy: boolean;
  onJoin: (server: ServerView) => void;
}>;

function ServerList({ servers, isBusy, onJoin }: ListProps): ReactElement {
  if (servers.length === 0) return <EmptyState message={serverStrings.directoryEmpty} />;
  return (
    <ul className="directory-list" aria-label={serverStrings.directoryList}>
      {servers.map((server) => (
        <li key={server.id}>
          <span>{server.name}</span>
          <Button
            aria-label={serverStrings.joinNamed(server.name)}
            disabled={isBusy}
            aria-busy={isBusy}
            onClick={() => {
              onJoin(server);
            }}
          >
            {serverStrings.join}
          </Button>
        </li>
      ))}
    </ul>
  );
}

type BodyProps = Readonly<{
  state: Loaded<{ items: readonly ServerView[] }>;
  isBusy: boolean;
  onJoin: (server: ServerView) => void;
  onRetry: () => void;
}>;

function Body({ state, isBusy, onJoin, onRetry }: BodyProps): ReactElement {
  if (state.status === 'loading') return <Skeleton label={serverStrings.loadingDirectory} />;
  if (state.status === 'error') {
    return (
      <ErrorState
        message={serverStrings.loadDirectoryFailed}
        requestId={state.requestId}
        onRetry={onRetry}
      />
    );
  }
  return <ServerList servers={state.data.items} isBusy={isBusy} onJoin={onJoin} />;
}

/** Dialog listing public servers, each with a Join button. */
export function DirectoryDialog({ onJoined, onClose }: DirectoryDialogProps): ReactElement {
  const { state, reload } = useLoad(fetchDirectory, 'directory');
  const { isBusy, errorText, run } = useSubmit();

  return (
    <Dialog title={serverStrings.directoryTitle} onClose={onClose}>
      <Body
        state={state}
        isBusy={isBusy}
        onJoin={(server) => {
          run(
            () => joinServer(server.id),
            () => {
              onJoined(server.id);
            },
          );
        }}
        onRetry={reload}
      />
      {errorText === null ? null : <p role="alert">{errorText}</p>}
      <div className="form-actions">
        <Button onClick={onClose}>{strings.close}</Button>
      </div>
    </Dialog>
  );
}
