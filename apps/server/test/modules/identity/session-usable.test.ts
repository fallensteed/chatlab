import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createIdentity } from '../../../src/modules/identity';
import { session } from '../../../src/modules/identity/adapters/schema';
import { useTestDatabase } from '../../support/db';
import { silentBus } from '../../support/silent-bus';

const IDLE_MS = 60_000;
const unusedOidc = {
  authorizationUrl: () => Promise.reject(new Error('unused')),
  exchange: () => Promise.reject(new Error('unused')),
};

describe('isSessionUsable', () => {
  const database = useTestDatabase();
  let now = new Date('2026-01-01T00:00:00Z');

  async function signedIn() {
    const identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: [] },
      oidc: unusedOidc,
      now: () => now,
      idleTimeoutMs: IDLE_MS,
    });
    await identity.signInUser({
      issuer: 'https://issuer.example',
      subject: 'ada',
      claims: { name: 'ada' },
      requestId: 'test',
      sourceAddress: '127.0.0.1',
    });
    const [row] = await database.db.select().from(session);
    return { identity, sessionId: row?.id ?? '' };
  }

  it('accepts a session in time', async () => {
    const { identity, sessionId } = await signedIn();

    expect(await identity.isSessionUsable(sessionId)).toBe(true);
  });

  it('ends a timed-out session as expired and refuses it', async () => {
    const { identity, sessionId } = await signedIn();
    now = new Date(now.getTime() + 2 * IDLE_MS);

    expect(await identity.isSessionUsable(sessionId)).toBe(false);

    const [row] = await database.db.select().from(session).where(eq(session.id, sessionId));
    expect(row?.state).toBe('expired');
  });

  it('refuses an unknown session', async () => {
    const { identity } = await signedIn();

    expect(await identity.isSessionUsable('00000000-0000-4000-8000-000000000000')).toBe(false);
  });
});
