import type { SessionCleanupRepo } from '../ports';
import { ENDED_SESSION_RETENTION_MS } from '../session-timing';

export interface CleanUpSessionsDependencies {
  cleanup: SessionCleanupRepo;
  now: () => Date;
}

/** Ends timed-out sessions, then drops long-ended sessions and stale login attempts. */
export async function cleanUpSessions(deps: CleanUpSessionsDependencies): Promise<void> {
  const now = deps.now();
  await deps.cleanup.expireTimedOut(now);
  await deps.cleanup.deleteEndedBefore(new Date(now.getTime() - ENDED_SESSION_RETENTION_MS));
  await deps.cleanup.deleteLoginAttemptsExpiredBefore(now);
}
