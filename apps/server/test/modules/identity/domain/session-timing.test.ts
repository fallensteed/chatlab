import { describe, expect, it } from 'vitest';
import {
  newSessionExpiries,
  planSessionTouch,
  sessionUsability,
  type SessionTimes,
  type SessionTimeouts,
} from '../../../../src/modules/identity/domain/session-timing';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const timeouts: SessionTimeouts = { idleMs: 12 * HOUR, absoluteMs: 168 * HOUR };
const now = new Date('2026-01-10T12:00:00Z');
const at = (offsetMs: number): Date => new Date(now.getTime() + offsetMs);

const session = (overrides: Partial<SessionTimes> = {}): SessionTimes => ({
  state: 'active',
  lastSeenAt: at(-10 * MINUTE),
  idleExpiresAt: at(HOUR),
  absoluteExpiresAt: at(24 * HOUR),
  ...overrides,
});

describe('newSessionExpiries', () => {
  it('adds the idle and absolute timeouts to now', () => {
    expect(newSessionExpiries(now, timeouts)).toEqual({
      idleExpiresAt: at(12 * HOUR),
      absoluteExpiresAt: at(168 * HOUR),
    });
  });
});

describe('sessionUsability', () => {
  it.each([
    ['active and in time', session(), 'usable'],
    ['idle expiry passed', session({ idleExpiresAt: at(-1) }), 'expired'],
    ['idle expiry exactly now', session({ idleExpiresAt: now }), 'expired'],
    ['absolute expiry passed', session({ absoluteExpiresAt: at(-1) }), 'expired'],
    ['revoked', session({ state: 'revoked' }), 'expired'],
    ['already expired', session({ state: 'expired' }), 'expired'],
  ])('%s is %s', (_name, input, expected) => {
    expect(sessionUsability(input, now)).toBe(expected);
  });
});

describe('planSessionTouch', () => {
  it('skips a touch when last seen under a minute ago', () => {
    expect(planSessionTouch(session({ lastSeenAt: at(-59_000) }), now, timeouts)).toBeNull();
  });

  it('touches at a minute and moves the idle expiry forward', () => {
    expect(planSessionTouch(session({ lastSeenAt: at(-MINUTE) }), now, timeouts)).toEqual({
      lastSeenAt: now,
      idleExpiresAt: at(12 * HOUR),
    });
  });

  it('never moves the idle expiry past the absolute expiry', () => {
    const nearEnd = session({ absoluteExpiresAt: at(2 * HOUR) });
    expect(planSessionTouch(nearEnd, now, timeouts)?.idleExpiresAt).toEqual(at(2 * HOUR));
  });
});
