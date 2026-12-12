import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const PAGE_SIZE = 2;

describe('query filtering around a hidden private channel', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  /** The routes a member of the server reads; each is fetched as bytes. */
  async function snapshot(token: string, channelsUrl: string, lobby: string) {
    const history = `/api/channels/${lobby}/messages?limit=${String(PAGE_SIZE)}`;
    const first = await world.call(token, 'GET', history);
    const cursor = String(first.body?.['nextCursor']);
    const second = await world.call(
      token,
      'GET',
      `${history}&cursor=${encodeURIComponent(cursor)}`,
    );
    const list = await world.call(token, 'GET', channelsUrl);
    return { list, first, second };
  }

  it('keeps channel.list, history pages, cursors and unread counts identical when a hidden private channel with messages and read state exists', async () => {
    const ada = await world.signIn('ada');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    const bob = await world.signIn('bob');
    await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
    const channelsUrl = `/api/servers/${serverId}/channels`;
    const lobby = idOf((await world.call(ada, 'POST', channelsUrl, { name: 'lobby' })).body);
    for (let n = 1; n <= 5; n += 1) {
      await world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
        clientKey: keyOf(n),
        body: `m${String(n)}`,
      });
    }
    await world.call(bob, 'PUT', `/api/channels/${lobby}/read-state`, { lastReadSeq: 2 });
    const without = await snapshot(bob, channelsUrl, lobby);

    const vault = idOf(
      (await world.call(ada, 'POST', channelsUrl, { name: 'vault', visibility: 'private' })).body,
    );
    for (let n = 10; n <= 12; n += 1) {
      await world.call(ada, 'POST', `/api/channels/${vault}/messages`, {
        clientKey: keyOf(n),
        body: `secret${String(n)}`,
      });
    }
    await world.call(ada, 'PUT', `/api/channels/${vault}/read-state`, { lastReadSeq: 1 });
    const withVault = await snapshot(bob, channelsUrl, lobby);

    expect(JSON.stringify(withVault)).toBe(JSON.stringify(without));
    expect(without.first.body).toHaveProperty('nextCursor');
    expect(without.list.body).toMatchObject({ items: [{ lastReadSeq: 2, unreadCount: 3 }] });
  });
});
