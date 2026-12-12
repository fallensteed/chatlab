import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { messagingWorld, type MessagingWorld } from '../../support/messaging-world';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const SEND_LIMIT = 2;

describe('read state and send limit', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database, (bus) => bus, SEND_LIMIT + 3);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  /** ada owns a public server with "lobby" holding `count` messages; bob has joined. */
  async function setup(count: number) {
    const ada = await world.signIn('ada');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    const bob = await world.signIn('bob');
    await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
    const channelsUrl = `/api/servers/${serverId}/channels`;
    const lobby = idOf((await world.call(ada, 'POST', channelsUrl, { name: 'lobby' })).body);
    const messages = `/api/channels/${lobby}/messages`;
    const ids: string[] = [];
    for (let n = 1; n <= count; n += 1) {
      const sent = await world.call(ada, 'POST', messages, {
        clientKey: keyOf(n),
        body: `m${String(n)}`,
      });
      ids.push(idOf(sent.body));
    }
    return {
      ada,
      bob,
      channelsUrl,
      lobby,
      messages,
      ids,
      readUrl: `/api/channels/${lobby}/read-state`,
    };
  }

  const lobbyItem = async (token: string, channelsUrl: string) => {
    const list = await world.call(token, 'GET', channelsUrl);
    return (list.body?.['items'] as Record<string, unknown>[])[0];
  };

  it('moves forward, keeps an older value as a no-op and returns the unread count', async () => {
    const { bob, readUrl } = await setup(4);

    const first = await world.call(bob, 'PUT', readUrl, { lastReadSeq: 3 });
    const older = await world.call(bob, 'PUT', readUrl, { lastReadSeq: 1 });

    expect(first).toEqual({ status: 200, body: { lastReadSeq: 3, unreadCount: 1 } });
    expect(older).toEqual({ status: 200, body: { lastReadSeq: 3, unreadCount: 1 } });
  });

  it('publishes one user-scope readStateUpdated only when the position moved', async () => {
    const { bob, lobby, readUrl } = await setup(2);
    const bobId = await world.userId('bob');
    const before = world.heard.length;

    await world.call(bob, 'PUT', readUrl, { lastReadSeq: 2 });
    await world.call(bob, 'PUT', readUrl, { lastReadSeq: 1 });

    await expect
      .poll(() => world.heard.slice(before))
      .toMatchObject([
        { scope: 'user', type: 'readStateUpdated', channelId: lobby, userId: bobId },
      ]);
    expect(world.heard.slice(before)).toHaveLength(1);
  });

  it('refuses a value above the channel last_seq with VALIDATION_FAILED', async () => {
    const { bob, readUrl } = await setup(2);

    const refused = await world.call(bob, 'PUT', readUrl, { lastReadSeq: 3 });

    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('answers a hidden private channel like a missing one', async () => {
    const { ada, bob, channelsUrl } = await setup(0);
    const vault = idOf(
      (await world.call(ada, 'POST', channelsUrl, { name: 'vault', visibility: 'private' })).body,
    );

    const hidden = await world.call(bob, 'PUT', `/api/channels/${vault}/read-state`, {
      lastReadSeq: 0,
    });

    expect(hidden.status).toBe(404);
  });

  it('counts only live messages above the read position, and edits do not add', async () => {
    const { ada, bob, channelsUrl, ids, readUrl } = await setup(4);
    await world.call(ada, 'DELETE', `/api/messages/${String(ids[3])}`);
    await world.call(ada, 'PATCH', `/api/messages/${String(ids[2])}`, { body: 'edited' });
    await world.call(bob, 'PUT', readUrl, { lastReadSeq: 1 });

    const item = await lobbyItem(bob, channelsUrl);

    expect(item).toMatchObject({ lastReadSeq: 1, unreadCount: 2 });
    expect((await lobbyItem(ada, channelsUrl))?.['unreadCount']).toBe(3);
  });

  it('shows a channel nobody read with every live message unread', async () => {
    const { bob, channelsUrl } = await setup(3);

    expect(await lobbyItem(bob, channelsUrl)).toMatchObject({ lastReadSeq: 0, unreadCount: 3 });
  });

  it('answers the third send in a minute with RATE_LIMITED when the limit is 2', async () => {
    await world.stop();
    await closeTestApps();
    world = await messagingWorld(database, (bus) => bus, SEND_LIMIT);
    const { ada, messages } = await setup(0);

    const replies = [];
    for (let n = 1; n <= SEND_LIMIT + 1; n += 1) {
      replies.push(await world.call(ada, 'POST', messages, { clientKey: keyOf(n), body: 'x' }));
    }

    expect(replies.map((reply) => reply.status)).toEqual([201, 201, 429]);
    expect(replies[2]?.body).toMatchObject({ error: { code: 'RATE_LIMITED' } });
  });
});
