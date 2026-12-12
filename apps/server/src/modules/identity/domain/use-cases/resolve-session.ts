import type { RunInTransaction, SessionPolicy, SessionTokens, StoredSession } from '../ports';
import { planSessionTouch, sessionUsability } from '../session-timing';

export interface ResolveSessionDependencies {
  inTransaction: RunInTransaction;
  tokens: SessionTokens;
  policy: SessionPolicy;
}

export type ResolvedSession =
  { ok: true; session: StoredSession } | { ok: false; reason?: 'user_disabled' };

/** Finds the session for a cookie; ends it when timed out and touches it when due. */
export async function resolveSession(
  deps: ResolveSessionDependencies,
  token: string,
): Promise<ResolvedSession> {
  const now = deps.policy.now();
  return deps.inTransaction(async (tx) => {
    const session = await tx.sessions.findByTokenHash(deps.tokens.hash(token));
    if (!session) return { ok: false };
    // Disabling revokes the sessions; the old cookie still tells the user why it stopped working.
    if (session.user.status === 'disabled') return { ok: false, reason: 'user_disabled' };
    if (session.state !== 'active') return { ok: false };
    if (sessionUsability(session, now) === 'expired') {
      await tx.sessions.end(session.id, 'expired', now);
      return { ok: false };
    }
    const touch = planSessionTouch(session, now, deps.policy.timeouts);
    if (touch) await tx.sessions.touch(session.id, touch);
    return { ok: true, session };
  });
}
