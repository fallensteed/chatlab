import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appUser } from '../../../src/modules/identity';
import { loginAttempt, session } from '../../../src/modules/identity/adapters/schema';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { messagingWorld, type MessagingWorld } from '../../support/messaging-world';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

describe('session cleanup job', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  const sessionsOf = async () => database.db.select().from(session);
  const ago = (ms: number) => new Date(Date.now() - ms);

  it('marks a timed-out session expired and keeps a live one active', async () => {
    await world.signIn('ada');
    await world.signIn('bob');
    const [timedOut, live] = await sessionsOf();
    await database.db
      .update(session)
      .set({ idleExpiresAt: ago(MINUTE_MS) })
      .where(eq(session.id, String(timedOut?.id)));

    await world.identity.cleanUpSessions();

    const rows = new Map((await sessionsOf()).map((row) => [row.id, row]));
    expect(rows.get(String(timedOut?.id))).toMatchObject({ state: 'expired' });
    expect(rows.get(String(timedOut?.id))?.endedAt).toBeInstanceOf(Date);
    expect(rows.get(String(live?.id))).toMatchObject({ state: 'active', endedAt: null });
  });

  it('deletes ended sessions more than an hour old and keeps recent ones', async () => {
    await world.signIn('ada');
    await world.signIn('bob');
    const [old, recent] = await sessionsOf();
    const end = (id: string | undefined, ageMs: number) =>
      database.db
        .update(session)
        .set({ state: 'revoked', endedAt: ago(ageMs) })
        .where(eq(session.id, String(id)));
    await end(old?.id, 61 * MINUTE_MS);
    await end(recent?.id, 59 * MINUTE_MS);

    await world.identity.cleanUpSessions();

    expect((await sessionsOf()).map((row) => row.id)).toEqual([recent?.id]);
    expect(await database.db.select().from(appUser)).toHaveLength(2);
  });

  it('deletes expired login attempts and keeps pending ones', async () => {
    const attempt = (label: string, expiresAt: Date) => ({
      bindingHash: Buffer.from(`binding-${label}`),
      stateHash: Buffer.from(`state-${label}`),
      nonce: label,
      codeVerifier: label,
      returnPath: '/',
      expiresAt,
    });
    await database.db
      .insert(loginAttempt)
      .values([attempt('old', ago(HOUR_MS)), attempt('pending', new Date(Date.now() + HOUR_MS))]);

    await world.identity.cleanUpSessions();

    const rows = await database.db.select().from(loginAttempt);
    expect(rows.map((row) => row.nonce)).toEqual(['pending']);
  });
});
