import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { upload } from '../../src/modules/files';
import { channelEvent } from '../../src/modules/messaging';
import { session } from '../../src/modules/identity/adapters/schema';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { createAndPut, filesFixture, type FilesFixture } from '../modules/files/files-fixture';

const HOUR_MS = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/** ADR-022 item 8: every replica runs every job, so two overlapping runs must end like one. */
describe('background jobs run twice at the same time', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;

  beforeEach(async () => {
    fixture = await filesFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  it('session cleanup expires a timed-out session once and keeps a live one', async () => {
    const [timedOut] = await database.db.select().from(session);
    await database.db
      .update(session)
      .set({ idleExpiresAt: ago(HOUR_MS) })
      .where(eq(session.id, String(timedOut?.id)));

    const runs = await Promise.allSettled([
      fixture.world.identity.cleanUpSessions(),
      fixture.world.identity.cleanUpSessions(),
    ]);

    expect(runs.map((run) => run.status)).toEqual(['fulfilled', 'fulfilled']);
    const rows = await database.db.select().from(session);
    expect(rows.filter((row) => row.state === 'expired')).toHaveLength(1);
    expect(rows.filter((row) => row.state === 'active').length).toBeGreaterThan(0);
  });

  it('event pruning removes old events once and keeps recent ones', async () => {
    await fixture.world.call(fixture.ada, 'POST', `/api/channels/${fixture.lobby}/messages`, {
      clientKey: '00000000-0000-4000-8000-000000000001',
      body: 'old',
    });
    await fixture.world.call(fixture.ada, 'POST', `/api/channels/${fixture.lobby}/messages`, {
      clientKey: '00000000-0000-4000-8000-000000000002',
      body: 'new',
    });
    await database.db
      .update(channelEvent)
      .set({ at: ago(100 * HOUR_MS) })
      .where(and(eq(channelEvent.channelId, fixture.lobby), eq(channelEvent.seq, 1)));

    const runs = await Promise.allSettled([
      fixture.world.messaging.pruneEvents(),
      fixture.world.messaging.pruneEvents(),
    ]);

    expect(runs.map((run) => run.status)).toEqual(['fulfilled', 'fulfilled']);
    const lobbyEvents = await database.db
      .select()
      .from(channelEvent)
      .where(eq(channelEvent.channelId, fixture.lobby));
    const seqs = lobbyEvents.map((row) => row.seq);
    expect(seqs).not.toContain(1);
    expect(seqs).toContain(2);
  });

  it('upload expiry expires a stale upload once and deletes its object', async () => {
    const stale = await createAndPut(fixture, fixture.ada, fixture.lobby);
    await database.db
      .update(upload)
      .set({ updatedAt: ago(2 * HOUR_MS) })
      .where(eq(upload.id, stale));

    const runs = await Promise.allSettled([
      fixture.world.files?.expireUploads(),
      fixture.world.files?.expireUploads(),
    ]);

    expect(runs.map((run) => run.status)).toEqual(['fulfilled', 'fulfilled']);
    const [row] = await database.db.select().from(upload).where(eq(upload.id, stale));
    expect(row).toMatchObject({ state: 'expired' });
    expect(row?.objectDeletedAt).toBeInstanceOf(Date);
    expect(fixture.store.keys()).toEqual([]);
  });
});
