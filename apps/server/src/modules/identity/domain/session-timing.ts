export type SessionState = 'active' | 'expired' | 'revoked';

export interface SessionTimeouts {
  idleMs: number;
  absoluteMs: number;
}

export interface SessionTimes {
  state: SessionState;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

export interface SessionTouch {
  lastSeenAt: Date;
  idleExpiresAt: Date;
}

/** Ended sessions are kept this long for audit trails before cleanup deletes them. */
export const ENDED_SESSION_RETENTION_MS = 3_600_000;

/** `last_seen_at` is written at most this often. */
export const TOUCH_INTERVAL_MS = 60_000;

/** Both expiry instants of a session created at `now`. */
export function newSessionExpiries(
  now: Date,
  timeouts: SessionTimeouts,
): Pick<SessionTimes, 'idleExpiresAt' | 'absoluteExpiresAt'> {
  return {
    idleExpiresAt: new Date(now.getTime() + timeouts.idleMs),
    absoluteExpiresAt: new Date(now.getTime() + timeouts.absoluteMs),
  };
}

/** A session is usable only while active and before both expiries. */
export function sessionUsability(session: SessionTimes, now: Date): 'usable' | 'expired' {
  const isInTime = now < session.idleExpiresAt && now < session.absoluteExpiresAt;
  return session.state === 'active' && isInTime ? 'usable' : 'expired';
}

/** The update to write for a usable session, or null when it was seen under a minute ago. */
export function planSessionTouch(
  session: SessionTimes,
  now: Date,
  timeouts: SessionTimeouts,
): SessionTouch | null {
  if (now.getTime() - session.lastSeenAt.getTime() < TOUCH_INTERVAL_MS) return null;
  const idleExpiry = now.getTime() + timeouts.idleMs;
  return {
    lastSeenAt: now,
    idleExpiresAt: new Date(Math.min(idleExpiry, session.absoluteExpiresAt.getTime())),
  };
}
