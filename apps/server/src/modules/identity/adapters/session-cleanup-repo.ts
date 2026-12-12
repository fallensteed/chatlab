import { and, eq, lt, or } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { SessionCleanupRepo } from '../domain/ports';
import { loginAttempt, session } from './schema';

/** Bulk maintenance of `session` and `login_attempt` rows. */
export function createSessionCleanupRepo(db: Queryable): SessionCleanupRepo {
  return {
    async expireTimedOut(now) {
      await db
        .update(session)
        .set({ state: 'expired', endedAt: now })
        .where(
          and(
            eq(session.state, 'active'),
            or(lt(session.idleExpiresAt, now), lt(session.absoluteExpiresAt, now)),
          ),
        );
    },
    async deleteEndedBefore(cutoff) {
      await db.delete(session).where(lt(session.endedAt, cutoff));
    },
    async deleteLoginAttemptsExpiredBefore(now) {
      await db.delete(loginAttempt).where(lt(loginAttempt.expiresAt, now));
    },
  };
}
