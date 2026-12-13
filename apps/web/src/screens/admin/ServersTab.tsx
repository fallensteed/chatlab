import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AppServerListResponse } from '@chatlab/contracts';
import { deleteAppServer, disableAppServer, enableAppServer, fetchAppServers } from '../../api';
import type { ApiResult } from '../../api';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable } from '../../components/DataTable';
import type { Column } from '../../components/DataTable';
import { usePagedLoad } from '../../use-paged-load';
import { useSubmit } from '../../use-submit';
import { useRowActions } from '../settings/use-row-actions';
import { neverStale } from './no-signal';
import { adminStrings, serverTabStrings as text } from './strings';

type AppServer = AppServerListResponse['items'][number];
type Pending = Readonly<{ kind: 'disable' | 'delete'; server: AppServer }>;
type Choose = (pending: Pending) => void;

function EnableOrDisable({
  server,
  choose,
  onEnable,
}: Readonly<{
  server: AppServer;
  choose: Choose;
  onEnable: (server: AppServer) => void;
}>): ReactElement {
  if (server.status === 'disabled') {
    return (
      <Button
        aria-label={text.enableServer(server.name)}
        onClick={() => {
          onEnable(server);
        }}
      >
        {text.enable}
      </Button>
    );
  }
  return (
    <Button
      aria-label={text.disableServer(server.name)}
      onClick={() => {
        choose({ kind: 'disable', server });
      }}
    >
      {text.disable}
    </Button>
  );
}

function RowButtons(
  props: Readonly<{ server: AppServer; choose: Choose; onEnable: (server: AppServer) => void }>,
): ReactElement {
  const { server, choose } = props;
  return (
    <>
      <EnableOrDisable {...props} />
      <Button
        variant="danger"
        aria-label={text.deleteServer(server.name)}
        onClick={() => {
          choose({ kind: 'delete', server });
        }}
      >
        {text.delete}
      </Button>
    </>
  );
}

function serverColumns(
  choose: Choose,
  onEnable: (server: AppServer) => void,
): readonly Column<AppServer>[] {
  return [
    { header: text.nameColumn, cell: (server) => server.name },
    {
      header: text.statusColumn,
      cell: (server) =>
        server.status === 'disabled' ? adminStrings.disabled : adminStrings.active,
    },
    { header: text.membersColumn, cell: (server) => String(server.memberCount) },
    {
      header: adminStrings.actionsColumn,
      cell: (server) => <RowButtons server={server} choose={choose} onEnable={onEnable} />,
    },
  ];
}

type ServerDialogProps = Readonly<{ pending: Pending; onDone: () => void; onClose: () => void }>;

function ServerDialog({ pending, onDone, onClose }: ServerDialogProps): ReactElement {
  const { isBusy, errorText, run } = useSubmit();
  const { server } = pending;
  const isDelete = pending.kind === 'delete';
  const call = (): Promise<ApiResult<undefined>> =>
    isDelete ? deleteAppServer(server.id) : disableAppServer(server.id);
  return (
    <ConfirmDialog
      title={isDelete ? text.deleteTitle(server.name) : text.disableTitle(server.name)}
      message={isDelete ? text.deleteMessage : text.disableMessage}
      confirmLabel={isDelete ? text.deleteConfirm : text.disableConfirm}
      {...(isDelete ? { typedConfirmation: { text: server.name, label: text.typeName } } : {})}
      isBusy={isBusy}
      errorText={errorText}
      onConfirm={() => {
        run(call, onDone);
      }}
      onClose={onClose}
    />
  );
}

/** Every server with status and member count; settings and messages are never opened from here. */
export function ServersTab(): ReactElement {
  const list = usePagedLoad(fetchAppServers, 'admin:servers', neverStale);
  const { toast, runDirect } = useRowActions(list.reload);
  const [pending, setPending] = useState<Pending | null>(null);
  const columns = serverColumns(setPending, (server) => {
    runDirect(() => enableAppServer(server.id));
  });
  return (
    <>
      <DataTable
        caption={text.caption}
        columns={columns}
        rowKey={(server) => server.id}
        list={list}
        loadingLabel={text.loading}
        emptyMessage={text.empty}
      />
      {pending === null ? null : (
        <ServerDialog
          pending={pending}
          onDone={() => {
            setPending(null);
            list.reload();
          }}
          onClose={() => {
            setPending(null);
          }}
        />
      )}
      {toast}
    </>
  );
}
