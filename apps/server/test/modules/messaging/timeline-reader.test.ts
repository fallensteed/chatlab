import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toMessageView } from '../../../src/modules/messaging';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { messagingWorld, type MessagingWorld } from '../../support/messaging-world';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);

describe('timeline reader', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  async function channelWithHistory() {
    const ada = await world.signIn('ada');
    const server = await world.call(ada, 'POST', '/api/servers', {
      name: 'Lab',
      visibility: 'public',
    });
    const url = `/api/servers/${idOf(server.body)}/channels`;
    const channelId = idOf((await world.call(ada, 'POST', url, { name: 'lobby' })).body);
    const messages = `/api/channels/${channelId}/messages`;
    const first = await world.call(ada, 'POST', messages, { clientKey: keyOf(1), body: 'one' });
    await world.call(ada, 'PATCH', `/api/messages/${idOf(first.body)}`, { body: 'one edited' });
    await world.call(ada, 'POST', messages, { clientKey: keyOf(2), body: 'two' });
    return { ada, channelId };
  }

  it('returns events after a seq in order with the current message', async () => {
    const { channelId } = await channelWithHistory();

    const all = await world.messaging.timeline.eventsAfter(channelId, 0, 10);
    const later = await world.messaging.timeline.eventsAfter(channelId, 1, 10);
    const capped = await world.messaging.timeline.eventsAfter(channelId, 0, 2);

    expect(all.map((event) => [event.seq, event.type])).toEqual([
      [1, 'messageCreated'],
      [2, 'messageEdited'],
      [3, 'messageCreated'],
    ]);
    expect(all[0]?.message.body).toBe('one edited');
    expect(later.map((event) => event.seq)).toEqual([2, 3]);
    expect(capped).toHaveLength(2);
  });

  it('reports the oldest retained seq, or null for a channel without events', async () => {
    const { channelId } = await channelWithHistory();

    expect(await world.messaging.timeline.oldestRetainedSeq(channelId)).toBe(1);
    expect(await world.messaging.timeline.oldestRetainedSeq(keyOf(5))).toBeNull();
  });

  it('builds views that carry clientKey only for the author', async () => {
    const { channelId } = await channelWithHistory();
    const [event] = await world.messaging.timeline.eventsAfter(channelId, 0, 1);
    const message = event?.message;
    if (!message) throw new Error('no event');

    const forAuthor = toMessageView(message, message.authorId);
    const forOther = toMessageView(message, keyOf(8));

    expect(forAuthor.clientKey).toBe(keyOf(1));
    expect(forOther).not.toHaveProperty('clientKey');
  });
});
