import type { RunInTransaction } from '../ports';
import { sessionUsability } from '../session-timing';

export interface CheckSessionDependencies {
  inTransaction: RunInTransaction;
  now: () => Date;
}

/** True while the session is active and in time; a session found timed out is ended as 'expired'. */
export async function isSessionUsable(
  deps: CheckSessionDependencies,
  sessionId: string,
): Promise<boolean> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const session = await tx.sessions.findById(sessionId);
    if (!session) return false;
    if (sessionUsability(session, now) === 'usable') return true;
    await tx.sessions.end(session.id, 'expired', now);
    return false;
  });
}
