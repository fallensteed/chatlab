import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServerEventSource } from '../../src/modules/realtime/adapters/server-events-source';
import { createFanOut } from '../../src/modules/realtime/adapters/fan-out';
import { createChannelAccessChecker } from '../../src/modules/realtime/adapters/channel-access';
import { createReadStateReader } from '../../src/modules/messaging';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';
import type { OpenedSocket } from '../support/ws-client';
import type { Caller } from '../../src/modules/servers';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const seqsOf = (socket: OpenedSocket): number[] =>
  socket.ofType('messageCreated').map((frame) => Number(frame.seq));
const REPLAY_CAP = 3;

describe('reconnect', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database, (bus) => bus, 500, { maxReplay: REPLAY_CAP });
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
    const send = async (count: number, from: number) => {
      for (let n = from; n < from + count; n += 1) {
        await world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
          clientKey: keyOf(n),
          body: `m${String(n)}`,
        });
      }
    };
    const subscribe = (socket: OpenedSocket, lastSeq: number | null) => {
      socket.send({ type: 'subscribe', channels: [{ channelId: lobby, lastSeq }] });
    };
    return { ada, bob, lobby, send, subscribe, serverId };
  }

  it('replays every missed event once, in order, then continues live without a duplicate', async () => {
    const { bob, send, subscribe } = await setup();
    const first = await world.connect(bob);
    subscribe(first, null);
    await expect.poll(() => first.ofType('subscribed')).toHaveLength(1);
    await send(2, 1);
    await expect.poll(() => seqsOf(first)).toEqual([1, 2]);
    first.close();
    await first.closed;
    await send(3, 3);

    const second = await world.connect(bob);
    subscribe(second, 2);
    await expect.poll(() => second.ofType('subscribed')).toHaveLength(1);
    await send(1, 6);

    await expect.poll(() => seqsOf(second)).toEqual([3, 4, 5, 6]);
    expect(second.ofType('subscribed')[0]?.payload).toMatchObject({ lastSeq: 5 });
    const order = second.frames.map((frame) => frame.type);
    expect(order.indexOf('subscribed')).toBeGreaterThan(order.indexOf('messageCreated'));
  });

  it('replays a message deleted since as a deleted view followed by its messageDeleted', async () => {
    const { ada, bob, lobby, send, subscribe } = await setup();
    await send(1, 1);
    const history = await world.call(ada, 'GET', `/api/channels/${lobby}/messages`);
    const messageId = idOf((history.body?.['items'] as Record<string, unknown>[])[0] ?? null);
    await world.call(ada, 'DELETE', `/api/messages/${messageId}`);

    const socket = await world.connect(bob);
    subscribe(socket, 0);

    await expect.poll(() => socket.ofType('subscribed')).toHaveLength(1);
    expect(socket.frames.filter((f) => f.scope === 'channel').map((f) => f.type)).toEqual([
      'messageCreated',
      'messageDeleted',
    ]);
    expect(socket.ofType('messageCreated')[0]?.payload).toMatchObject({
      message: { state: 'deleted', body: null },
    });
  });

  it('answers resyncRequired when the client is more than the replay cap behind', async () => {
    const { bob, send, subscribe } = await setup();
    await send(REPLAY_CAP + 1, 1);
    const socket = await world.connect(bob);

    subscribe(socket, 0);

    await expect.poll(() => socket.ofType('resyncRequired')).toHaveLength(1);
    expect(socket.ofType('resyncRequired')[0]?.payload).toMatchObject({
      code: 'RESYNC_REQUIRED',
      reason: 'tooFarBehind',
      lastSeq: REPLAY_CAP + 1,
    });
    expect(socket.ofType('messageCreated')).toHaveLength(0);
    await send(1, 9);
    await expect.poll(() => seqsOf(socket)).toEqual([REPLAY_CAP + 2]);
  });

  describe('bus reconnect', () => {
    it('catches up from the log after the bus came back, and ignores references it already sent', async () => {
      const { lobby, send } = await setup();
      const bobId = await world.userId('bob');
      const caller: Caller = {
        userId: bobId,
        displayName: 'bob',
        userStatus: 'active',
        isAppAdmin: false,
        requestId: 'test',
      };
      const received: { seq: number | null }[] = [];
      const fanOut = createFanOut({
        timeline: world.messaging.timeline,
        access: createChannelAccessChecker(database.db),
        serverEvents: createServerEventSource(database.db),
        readState: createReadStateReader(database.db),
        maxReplay: 1000,
        maxSubscriptions: 10,
        stamp: () => ({ id: '00000000-0000-4000-8000-000000000001', at: new Date().toISOString() }),
      });
      fanOut.attach({
        id: 'tab',
        caller,
        sessionId: 'session',
        close: () => undefined,
        send: (frame) => received.push(frame),
      });
      await fanOut.subscribe('tab', [{ channelId: lobby, lastSeq: null }]);

      await send(3, 1); // this fan-out hears nothing: it is not subscribed to the bus
      await fanOut.onReconnect();
      await fanOut.onNotification({
        scope: 'channel',
        type: 'messageCreated',
        channelId: lobby,
        seq: 3,
      });

      expect(received.filter((frame) => frame.seq !== null).map((frame) => frame.seq)).toEqual([
        1, 2, 3,
      ]);
    });
  });
});
