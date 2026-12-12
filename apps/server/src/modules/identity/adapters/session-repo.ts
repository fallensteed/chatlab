import { and, eq, type SQL } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { SessionRepo, StoredSession } from '../domain/ports';
import type { SessionState } from '../domain/session-timing';
import { appUser, session } from './schema';

function asSessionState(state: string): SessionState {
  return state === 'expired' || state === 'revoked' ? state : 'active';
}

function toStoredSession(
  row: typeof session.$inferSelect,
  user: typeof appUser.$inferSelect,
): StoredSession {
  return {
    id: row.id,
    state: asSessionState(row.state),
    lastSeenAt: row.lastSeenAt,
    idleExpiresAt: row.idleExpiresAt,
    absoluteExpiresAt: row.absoluteExpiresAt,
    user: {
      id: user.id,
      displayName: user.displayName,
      isAppAdmin: user.isAppAdmin,
      status: user.status === 'disabled' ? 'disabled' : 'active',
    },
  };
}

async function findWhere(tx: Queryable, condition: SQL): Promise<StoredSession | null> {
  const [row] = await tx
    .select({ session, user: appUser })
    .from(session)
    .innerJoin(appUser, eq(appUser.id, session.userId))
    .where(condition);
  return row ? toStoredSession(row.session, row.user) : null;
}

/** Sessions stored in `session`, looked up by the hash of the cookie value. */
export function createSessionRepo(tx: Queryable): SessionRepo {
  return {
    async create(newSession) {
      await tx.insert(session).values({
        tokenHash: newSession.tokenHash,
        userId: newSession.userId,
        createdAt: newSession.now,
        lastSeenAt: newSession.now,
        idleExpiresAt: newSession.idleExpiresAt,
        absoluteExpiresAt: newSession.absoluteExpiresAt,
      });
    },
    findByTokenHash: (tokenHash) => findWhere(tx, eq(session.tokenHash, tokenHash)),
    findById: (id) => findWhere(tx, eq(session.id, id)),
    async end(id, state, now) {
      await tx
        .update(session)
        .set({ state, endedAt: now })
        .where(and(eq(session.id, id), eq(session.state, 'active')));
    },
    async touch(id, touch) {
      await tx
        .update(session)
        .set({ lastSeenAt: touch.lastSeenAt, idleExpiresAt: touch.idleExpiresAt })
        .where(eq(session.id, id));
    },
  };
}
