import { and, asc, eq, sql } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { UserStatus } from '../domain/ports';
import { appUser, session } from './schema';

/** A user as app admins see them, with the e-mail that only they may read. */
export interface UserAdminRow {
  id: string;
  displayName: string;
  email: string | null;
  status: UserStatus;
  isAppAdmin: boolean;
  createdAt: Date;
}

/** Keyset position in the user list: when the user joined, then id. */
export interface UserListKey {
  createdAt: Date;
  id: string;
}

const adminColumns = {
  id: appUser.id,
  displayName: appUser.displayName,
  email: appUser.email,
  status: appUser.status,
  isAppAdmin: appUser.isAppAdmin,
  createdAt: appUser.createdAt,
};

const toAdminRow = (row: Omit<UserAdminRow, 'status'> & { status: string }): UserAdminRow => ({
  ...row,
  status: row.status === 'disabled' ? 'disabled' : 'active',
});

/** Users oldest first; fetches `limit` rows after `after` so callers can ask for one extra. */
export async function listUsers(
  tx: Queryable,
  page: { after: UserListKey | undefined; limit: number },
): Promise<UserAdminRow[]> {
  const { after } = page;
  const rows = await tx
    .select(adminColumns)
    .from(appUser)
    .where(after && sql`(${appUser.createdAt}, ${appUser.id}) > (${after.createdAt}, ${after.id})`)
    .orderBy(asc(appUser.createdAt), asc(appUser.id))
    .limit(page.limit);
  return rows.map(toAdminRow);
}

/** One user by id, or null. */
export async function findUser(tx: Queryable, userId: string): Promise<UserAdminRow | null> {
  const [row] = await tx.select(adminColumns).from(appUser).where(eq(appUser.id, userId));
  return row ? toAdminRow(row) : null;
}

/** Sets the account status; a disabled user cannot sign in. */
export async function setUserStatus(
  tx: Queryable,
  userId: string,
  status: UserStatus,
  now: Date,
): Promise<void> {
  await tx.update(appUser).set({ status, updatedAt: now }).where(eq(appUser.id, userId));
}

/** Ends every active session of the user as 'revoked'. */
export async function revokeAllSessionsOf(tx: Queryable, userId: string, now: Date): Promise<void> {
  await tx
    .update(session)
    .set({ state: 'revoked', endedAt: now })
    .where(and(eq(session.userId, userId), eq(session.state, 'active')));
}
