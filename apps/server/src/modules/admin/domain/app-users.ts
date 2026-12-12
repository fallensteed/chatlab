import type { AppUserListResponse, PageRequest } from '@chatlab/contracts';
import { decodeCursor, requireAllowed, ServerRuleError, toPage, type Caller } from '../../servers';
import type { UserAdminRow, UserListKey } from '../../identity';
import { appAuditOf } from './app-audit';
import type { AdminDependencies, AdminTransaction } from './ports';

const CURSOR_KEY_SIZE = 2;

function userKey(cursor: string | undefined): UserListKey | undefined {
  const [at, id] = decodeCursor(cursor, CURSOR_KEY_SIZE) ?? [];
  return at === undefined || id === undefined ? undefined : { createdAt: new Date(at), id };
}

function toUserView({ id, displayName, email, status, isAppAdmin }: UserAdminRow) {
  return { id, displayName, email, status, isAppAdmin };
}

/** Lists every user, oldest first (`app.user.list`). */
export function listUsers(
  deps: AdminDependencies,
  caller: Caller,
  page: PageRequest,
): Promise<AppUserListResponse> {
  requireAllowed(caller, 'app.user.list', {});
  return deps.inTransaction(async (tx) => {
    const rows = await tx.users.list({ after: userKey(page.cursor), limit: page.limit + 1 });
    return toPage(rows, page.limit, toUserView, (row) => [row.createdAt.toISOString(), row.id]);
  });
}

async function requireUser(tx: AdminTransaction, userId: string): Promise<UserAdminRow> {
  const user = await tx.users.find(userId);
  if (!user) throw new ServerRuleError('NOT_FOUND', 'No such user');
  return user;
}

/** Disables a user, ends their sessions and closes their sockets (`app.user.disable`). */
export function disableUser(
  deps: AdminDependencies,
  caller: Caller,
  userId: string,
): Promise<void> {
  requireAllowed(caller, 'app.user.disable', {
    guards: { targetIsCaller: userId === caller.userId },
  });
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const user = await requireUser(tx, userId);
    await tx.users.setStatus(userId, 'disabled', now);
    await tx.users.revokeAllSessionsOf(userId, now);
    await tx.recordAudit(
      appAuditOf(caller, now, {
        action: 'app.user.disable',
        targetType: 'user',
        targetId: userId,
        before: { status: user.status },
        after: { status: 'disabled' },
      }),
    );
    await tx.publish({ scope: 'user', type: 'sessionRevoked', userId, reason: 'disabled' });
  });
}

/** Lets a disabled user sign in again (`app.user.enable`). */
export function enableUser(deps: AdminDependencies, caller: Caller, userId: string): Promise<void> {
  requireAllowed(caller, 'app.user.enable', {});
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const user = await requireUser(tx, userId);
    await tx.users.setStatus(userId, 'active', now);
    await tx.recordAudit(
      appAuditOf(caller, now, {
        action: 'app.user.enable',
        targetType: 'user',
        targetId: userId,
        before: { status: user.status },
        after: { status: 'active' },
      }),
    );
  });
}
