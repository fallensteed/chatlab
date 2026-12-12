import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';
import type { OpenedSocket } from '../support/ws-client';

const MESSAGE_COUNT = 50;
const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const seqsOf = (socket: OpenedSocket): number[] =>
  socket.ofType('messageCreated').map((frame) => Number(frame.seq));

describe('ordered delivery', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  async function setup() {
    const ada = await world.signIn('ada');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    const bob = await world.signIn('bob');
    await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
    const lobby = idOf(
      (await world.call(ada, 'POST', `/api/servers/${serverId}/channels`, { name: 'lobby' })).body,
    );
    const subscribe = async (token: string) => {
      const socket = await world.connect(token);
      socket.send({ type: 'subscribe', channels: [{ channelId: lobby, lastSeq: null }] });
      await expect.poll(() => socket.ofType('subscribed')).toHaveLength(1);
      return socket;
    };
    return { ada, bob, lobby, subscribe, serverId };
  }

  it(
    'gives two connected clients 50 sends in strictly increasing seq order',
    { timeout: 60_000 },
    async () => {
      const { ada, bob, lobby, subscribe } = await setup();
      const adaSocket = await subscribe(ada);
      const bobSocket = await subscribe(bob);

      for (let n = 1; n <= MESSAGE_COUNT; n += 1) {
        await world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
          clientKey: keyOf(n),
          body: `m${String(n)}`,
        });
      }

      const expected = Array.from({ length: MESSAGE_COUNT }, (_, index) => index + 1);
      await expect.poll(() => seqsOf(bobSocket)).toHaveLength(MESSAGE_COUNT);
      await expect.poll(() => seqsOf(adaSocket)).toHaveLength(MESSAGE_COUNT);
      expect(seqsOf(bobSocket)).toEqual(expected);
      expect(seqsOf(adaSocket)).toEqual(expected);
    },
  );

  it('shows clientKey only to the author and delivers edits and deletes in the same order', async () => {
    const { ada, bob, lobby, subscribe } = await setup();
    const adaSocket = await subscribe(ada);
    const bobSocket = await subscribe(bob);
    const url = `/api/channels/${lobby}/messages`;

    const sent = await world.call(ada, 'POST', url, { clientKey: keyOf(1), body: 'first' });
    await world.call(ada, 'PATCH', `/api/messages/${idOf(sent.body)}`, { body: 'edited' });
    await world.call(ada, 'DELETE', `/api/messages/${idOf(sent.body)}`);

    await expect.poll(() => bobSocket.frames.filter((f) => f.scope === 'channel')).toHaveLength(3);
    const types = bobSocket.frames.filter((f) => f.scope === 'channel').map((f) => f.type);
    expect(types).toEqual(['messageCreated', 'messageEdited', 'messageDeleted']);
    expect(bobSocket.ofType('messageCreated')[0]?.payload).not.toHaveProperty('message.clientKey');
    await expect.poll(() => adaSocket.ofType('messageCreated')).toHaveLength(1);
    expect(adaSocket.ofType('messageCreated')[0]?.payload).toHaveProperty(
      'message.clientKey',
      keyOf(1),
    );
  });

  it('sends readStateUpdated to the reader own sockets only', async () => {
    const { ada, bob, lobby, subscribe } = await setup();
    const adaSocket = await subscribe(ada);
    const bobTab = await subscribe(bob);
    await world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
      clientKey: keyOf(1),
      body: 'hello',
    });

    await world.call(bob, 'PUT', `/api/channels/${lobby}/read-state`, { lastReadSeq: 1 });

    await expect.poll(() => bobTab.ofType('readStateUpdated')).toHaveLength(1);
    expect(bobTab.ofType('readStateUpdated')[0]?.payload).toEqual({
      channelId: lobby,
      lastReadSeq: 1,
    });
    expect(adaSocket.ofType('readStateUpdated')).toHaveLength(0);
  });

  it('stops delivering a private channel to a socket whose user left it', async () => {
    const { ada, bob, serverId, subscribe } = await setup();
    const vault = idOf(
      (
        await world.call(ada, 'POST', `/api/servers/${serverId}/channels`, {
          name: 'vault',
          visibility: 'private',
        })
      ).body,
    );
    await world.call(ada, 'PUT', `/api/channels/${vault}/members/${await world.userId('bob')}`);
    const bobSocket = await world.connect(bob);
    bobSocket.send({ type: 'subscribe', channels: [{ channelId: vault, lastSeq: null }] });
    await expect.poll(() => bobSocket.ofType('subscribed')).toHaveLength(1);
    const adaSocket = await subscribe(ada);
    adaSocket.send({ type: 'subscribe', channels: [{ channelId: vault, lastSeq: null }] });
    await expect.poll(() => adaSocket.ofType('subscribed')).toHaveLength(2);
    await world.call(ada, 'DELETE', `/api/channels/${vault}/members/${await world.userId('bob')}`);

    await world.call(ada, 'POST', `/api/channels/${vault}/messages`, {
      clientKey: keyOf(9),
      body: 'secret',
    });

    await expect.poll(() => adaSocket.ofType('messageCreated')).toHaveLength(1);
    expect(bobSocket.ofType('messageCreated')).toHaveLength(0);
  });
});
