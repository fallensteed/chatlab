import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AppUserListResponse } from '@chatlab/contracts';
import { disableUser, enableUser, fetchAppUsers } from '../../api';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable } from '../../components/DataTable';
import type { Column } from '../../components/DataTable';
import { usePagedLoad } from '../../use-paged-load';
import { useSubmit } from '../../use-submit';
import { useRowActions } from '../settings/use-row-actions';
import { neverStale } from './no-signal';
import { adminStrings, userTabStrings as text } from './strings';

type AppUser = AppUserListResponse['items'][number];

type RowHandlers = Readonly<{
  onDisable: (person: AppUser) => void;
  onEnable: (person: AppUser) => void;
}>;

function rowAction(person: AppUser, userId: string, handlers: RowHandlers): ReactElement | null {
  if (person.id === userId) return null;
  if (person.status === 'disabled') {
    return (
      <Button
        aria-label={text.enableUser(person.displayName)}
        onClick={() => {
          handlers.onEnable(person);
        }}
      >
        {text.enable}
      </Button>
    );
  }
  return (
    <Button
      aria-label={text.disableUser(person.displayName)}
      onClick={() => {
        handlers.onDisable(person);
      }}
    >
      {text.disable}
    </Button>
  );
}

function userColumns(userId: string, handlers: RowHandlers): readonly Column<AppUser>[] {
  return [
    {
      header: text.nameColumn,
      cell: (person) =>
        person.id === userId ? `${person.displayName} ${text.you}` : person.displayName,
    },
    { header: text.emailColumn, cell: (person) => person.email ?? text.noEmail },
    {
      header: text.statusColumn,
      cell: (person) =>
        person.status === 'disabled' ? adminStrings.disabled : adminStrings.active,
    },
    {
      header: text.roleColumn,
      cell: (person) => (person.isAppAdmin ? adminStrings.appAdminFlag : null),
    },
    { header: adminStrings.actionsColumn, cell: (person) => rowAction(person, userId, handlers) },
  ];
}

type DisableDialogProps = Readonly<{ person: AppUser; onDone: () => void; onClose: () => void }>;

function DisableUserDialog({ person, onDone, onClose }: DisableDialogProps): ReactElement {
  const { isBusy, errorText, run } = useSubmit({ FORBIDDEN: adminStrings.askAnotherAdmin });
  return (
    <ConfirmDialog
      title={text.disableTitle(person.displayName)}
      message={text.disableMessage}
      confirmLabel={text.disableConfirm}
      isBusy={isBusy}
      errorText={errorText}
      onConfirm={() => {
        run(() => disableUser(person.id), onDone);
      }}
      onClose={onClose}
    />
  );
}

/** Everyone on the app; Disable asks first, the caller's own row has none. */
export function UsersTab({ userId }: Readonly<{ userId: string }>): ReactElement {
  const list = usePagedLoad(fetchAppUsers, 'admin:users', neverStale);
  const { toast, runDirect } = useRowActions(list.reload);
  const [pending, setPending] = useState<AppUser | null>(null);
  const handlers: RowHandlers = {
    onDisable: setPending,
    onEnable: (person) => {
      runDirect(() => enableUser(person.id));
    },
  };
  return (
    <>
      <DataTable
        caption={text.caption}
        columns={userColumns(userId, handlers)}
        rowKey={(person) => person.id}
        list={list}
        loadingLabel={text.loading}
        emptyMessage={text.empty}
      />
      {pending === null ? null : (
        <DisableUserDialog
          person={pending}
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
