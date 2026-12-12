import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { channelEvent } from '../../../src/modules/messaging';
import { planResume } from '../../../src/modules/realtime/domain/resume';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { messagingWorld, type MessagingWorld } from '../../support/messaging-world';

const HOUR_MS = 3_600_000;
const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);

describe('event prune job', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  async function channelWithThreeEvents() {
    const ada = await world.signIn('ada');
    const server = await world.call(ada, 'POST', '/api/servers', {
      name: 'Lab',
      visibility: 'public',
    });
    const url = `/api/servers/${idOf(server.body)}/channels`;
    const channelId = idOf((await world.call(ada, 'POST', url, { name: 'lobby' })).body);
    for (const n of [1, 2, 3]) {
      await world.call(ada, 'POST', `/api/channels/${channelId}/messages`, {
        clientKey: keyOf(n),
        body: 'message ' + String(n),
      });
    }
    return channelId;
  }
  const ageEvents = (channelId: string, ageMs: number) =>
    database.db
      .update(channelEvent)
      .set({ at: new Date(Date.now() - ageMs) })
      .where(eq(channelEvent.channelId, channelId));

  it('removes events older than 72 hours and keeps newer ones', async () => {
    const channelId = await channelWithThreeEvents();
    await database.db
      .update(channelEvent)
      .set({ at: new Date(Date.now() - 73 * HOUR_MS) })
      .where(eq(channelEvent.seq, 1));
    await database.db
      .update(channelEvent)
      .set({ at: new Date(Date.now() - 71 * HOUR_MS) })
      .where(eq(channelEvent.seq, 2));

    await world.messaging.pruneEvents();

    const remaining = await database.db
      .select({ seq: channelEvent.seq })
      .from(channelEvent)
      .where(eq(channelEvent.channelId, channelId));
    expect(remaining.map((row) => row.seq).sort((a, b) => a - b)).toEqual([2, 3]);
  });

  it('makes a resume from before the pruned events ask for a resync', async () => {
    const channelId = await channelWithThreeEvents();
    await ageEvents(channelId, 80 * HOUR_MS);
    await world.messaging.pruneEvents();

    const oldest = await world.messaging.timeline.oldestRetainedSeq(channelId);

    expect(oldest).toBeNull();
    expect(planResume(1, oldest, 3, 1000)).toEqual({ kind: 'resync', reason: 'retention' });
  });
});
