import type { AppServerListResponse, PageRequest } from '@chatlab/contracts';
import {
  decodeCursor,
  requireAllowed,
  ServerRuleError,
  toPage,
  type Caller,
  type ServerAdminKey,
  type ServerAdminRow,
} from '../../servers';
import { appAuditOf } from './app-audit';
import type { AdminDependencies, AdminTransaction } from './ports';

const CURSOR_KEY_SIZE = 2;

function serverKey(cursor: string | undefined): ServerAdminKey | undefined {
  const [at, id] = decodeCursor(cursor, CURSOR_KEY_SIZE) ?? [];
  return at === undefined || id === undefined ? undefined : { createdAt: new Date(at), id };
}

function toServerListItem({ id, name, visibility, status, memberCount }: ServerAdminRow) {
  return { id, name, visibility, status, memberCount };
}

/** Lists every live server with its status and member count (`app.server.list`). */
export function listServers(
  deps: AdminDependencies,
  caller: Caller,
  page: PageRequest,
): Promise<AppServerListResponse> {
  requireAllowed(caller, 'app.server.list', {});
  return deps.inTransaction(async (tx) => {
    const rows = await tx.servers.list({ after: serverKey(page.cursor), limit: page.limit + 1 });
    return toPage(rows, page.limit, toServerListItem, (row) => [
      row.createdAt.toISOString(),
      row.id,
    ]);
  });
}

async function requireServer(tx: AdminTransaction, serverId: string): Promise<ServerAdminRow> {
  const found = await tx.servers.find(serverId);
  if (!found) throw new ServerRuleError('NOT_FOUND', 'No such server');
  return found;
}

type StatusAction = 'app.server.disable' | 'app.server.enable';

/** Moves a server between 'active' and 'disabled'; disabling tells its members it is gone. */
function changeStatus(action: StatusAction, status: 'active' | 'disabled') {
  return (deps: AdminDependencies, caller: Caller, serverId: string): Promise<void> => {
    requireAllowed(caller, action, {});
    const now = deps.now();
    return deps.inTransaction(async (tx) => {
      const found = await requireServer(tx, serverId);
      await tx.servers.setStatus(serverId, status, now);
      await tx.recordAudit(
        appAuditOf(caller, now, {
          action,
          targetType: 'server',
          targetId: serverId,
          before: { status: found.status },
          after: { status },
        }),
      );
      if (status === 'disabled') {
        await tx.publish({ scope: 'server', type: 'serverDeleted', serverId, reason: 'disabled' });
      }
    });
  };
}

/** Disables a server: members lose access until it is enabled (`app.server.disable`). */
export const disableServer = changeStatus('app.server.disable', 'disabled');

/** Restores a disabled server (`app.server.enable`). */
export const enableServer = changeStatus('app.server.enable', 'active');

/** Soft-deletes a server and tells its members (`app.server.delete`). */
export function deleteServer(
  deps: AdminDependencies,
  caller: Caller,
  serverId: string,
): Promise<void> {
  requireAllowed(caller, 'app.server.delete', {});
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const found = await requireServer(tx, serverId);
    await tx.servers.softDelete(serverId, now);
    await tx.recordAudit(
      appAuditOf(caller, now, {
        action: 'app.server.delete',
        targetType: 'server',
        targetId: serverId,
        before: { status: found.status },
        after: { deleted: true },
      }),
    );
    await tx.publish({ scope: 'server', type: 'serverDeleted', serverId });
  });
}
