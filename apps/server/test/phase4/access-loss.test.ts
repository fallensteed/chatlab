import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable } from '../../src/db/client';
import { createChannelAccessChecker } from '../../src/modules/realtime/adapters/channel-access';
import { createFanOut } from '../../src/modules/realtime/adapters/fan-out';
import { createServerEventSource } from '../../src/modules/realtime/adapters/server-events-source';
import { createReadStateReader } from '../../src/modules/messaging';
import { createChannelRepo } from '../../src/modules/channels/adapters/channel-repo';
import type { RealtimeBus } from '../../src/modules/realtime';
import { createTransactionRunner } from '../../src/modules/servers/adapters/transaction';
import type { Caller, ServersDependencies } from '../../src/modules/servers/domain/ports';
import { banMember } from '../../src/modules/servers/domain/use-cases/ban';
import { removeMember } from '../../src/modules/servers/domain/use-cases/remove';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';
import type { OpenedSocket } from '../support/ws-client';

const SESSION_ENDED = 4401;
const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const typesOf = (socket: OpenedSocket): string[] => socket.frames.map((frame) => frame.type);

describe('losing access while connected', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;
  let bus: RealtimeBus<Queryable>;

  beforeEach(async () => {
    world = await messagingWorld(database, (pgBus) => {
      bus = pgBus;
      return pgBus;
    });
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  async function adaCaller(): Promise<Caller> {
    return {
      userId: await world.userId('ada'),
      displayName: 'ada',
      userStatus: 'active',
      isAppAdmin: false,
      requestId: 'test',
    };
  }
  const serversDeps = (): ServersDependencies => ({
    inTransaction: createTransactionRunner(database.db, bus),
    creationPolicy: { current: () => Promise.resolve('everyone') },
    membershipEndedHook: {
      membershipEnded: (tx, serverId, userId) =>
        createChannelRepo(tx).deleteMemberships(serverId, userId),
    },
    randomBytes: (size) => Buffer.alloc(size, 1),
    now: () => new Date(),
  });

  /** ada owns the server with a public lobby and a private vault; bob is in both. */
  async function setup() {
    const ada = await world.signIn('ada');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    const bob = await world.signIn('bob');
    await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
    const create = async (name: string, visibility: string) =>
      idOf(
        (await world.call(ada, 'POST', `/api/servers/${serverId}/channels`, { name, visibility }))
          .body,
      );
    const lobby = await create('lobby', 'public');
    const vault = await create('vault', 'private');
    const bobId = await world.userId('bob');
    await world.call(ada, 'PUT', `/api/channels/${vault}/members/${bobId}`);
    const send = (channelId: string, n: number) =>
      world.call(ada, 'POST', `/api/channels/${channelId}/messages`, {
        clientKey: keyOf(n),
        body: `m${String(n)}`,
      });
    const watch = async (token: string, channelIds: string[]) => {
      const socket = await world.connect(token);
      socket.send({
        type: 'subscribe',
        channels: channelIds.map((channelId) => ({ channelId, lastSeq: null })),
      });
      await expect.poll(() => socket.ofType('subscribed')).toHaveLength(channelIds.length);
      return socket;
    };
    return { ada, bob, bobId, serverId, lobby, vault, send, watch };
  }

  it('tells a removed ChannelMember, then sends them no later message of that channel', async () => {
    const { ada, bob, bobId, vault, send, watch } = await setup();
    const socket = await watch(bob, [vault]);
    const control = await watch(ada, [vault]);

    await world.call(ada, 'DELETE', `/api/channels/${vault}/members/${bobId}`);
    await send(vault, 1);

    await expect.poll(() => control.ofType('messageCreated')).toHaveLength(1);
    expect(socket.ofType('channelMemberRemoved')).toHaveLength(1);
    expect(socket.ofType('messageCreated')).toHaveLength(0);
  });

  it.each([
    ['removed', 'memberRemoved', removeMember],
    ['banned', 'memberBanned', banMember],
  ] as const)(
    'sends a %s member the event and nothing later of that server',
    async (_label, eventType, endMembership) => {
      const { ada, bob, bobId, serverId, lobby, vault, send, watch } = await setup();
      const socket = await watch(bob, [lobby, vault]);
      const control = await world.connect(ada);

      await endMembership(serversDeps(), await adaCaller(), serverId, bobId);
      await send(lobby, 1);
      await send(vault, 2);
      await world.call(ada, 'POST', `/api/servers/${serverId}/channels`, { name: 'later' });

      await world.call(ada, 'PATCH', `/api/servers/${serverId}`, { name: 'Lab 2' });
      await expect.poll(() => control.ofType('serverUpdated')).toHaveLength(1);
      expect(typesOf(socket)).toEqual(['ready', 'subscribed', 'subscribed', eventType]);
    },
  );

  it('answers a resubscribe after removal with subscribeDenied and no replay', async () => {
    const { ada, bob, bobId, vault, send, watch } = await setup();
    await send(vault, 1);
    const socket = await watch(bob, [vault]);
    await world.call(ada, 'DELETE', `/api/channels/${vault}/members/${bobId}`);
    await expect.poll(() => socket.ofType('channelMemberRemoved')).toHaveLength(1);

    socket.send({ type: 'subscribe', channels: [{ channelId: vault, lastSeq: 0 }] });

    await expect.poll(() => socket.ofType('subscribeDenied')).toHaveLength(1);
    expect(socket.ofType('subscribeDenied')[0]?.payload).toEqual({
      channelId: vault,
      code: 'NOT_FOUND',
    });
    expect(socket.ofType('messageCreated')).toHaveLength(0);
  });

  it('closes only the signed-out session with 4401 after sessionRevoked', async () => {
    const ada = await world.signIn('ada');
    const otherTab = await world.signIn('ada');
    const leaving = await world.connect(ada);
    const staying = await world.connect(otherTab);

    await world.call(ada, 'POST', '/api/auth/logout');

    expect(await leaving.closed).toBe(SESSION_ENDED);
    expect(leaving.ofType('sessionRevoked')[0]?.payload).toEqual({ reason: 'signedOut' });
    expect(staying.raw.readyState).toBe(staying.raw.OPEN);
    expect(typesOf(staying)).toEqual(['ready']);
  });

  it('tells members the server was deleted', async () => {
    const { ada, bob, serverId, lobby, watch } = await setup();
    const socket = await watch(bob, [lobby]);

    await world.call(ada, 'DELETE', `/api/servers/${serverId}`);

    await expect.poll(() => socket.ofType('serverDeleted')).toHaveLength(1);
    expect(socket.ofType('serverDeleted')[0]?.payload).toEqual({ reason: 'deleted' });
  });

  it('stops delivering a server channel to a connection once serverDeleted reached it', async () => {
    const { bobId, serverId, lobby, send } = await setup();
    const fanOut = createFanOut({
      timeline: world.messaging.timeline,
      access: createChannelAccessChecker(database.db),
      serverEvents: createServerEventSource(database.db),
      readState: createReadStateReader(database.db),
      maxReplay: 1000,
      maxSubscriptions: 10,
      stamp: () => ({ id: keyOf(99), at: new Date().toISOString() }),
    });
    const received: string[] = [];
    fanOut.attach({
      id: 'tab',
      sessionId: 'session',
      close: () => undefined,
      caller: { ...(await adaCaller()), userId: bobId },
      send: (frame) => received.push(frame.type),
    });
    await fanOut.subscribe('tab', [{ channelId: lobby, lastSeq: null }]);
    await send(lobby, 1);
    await fanOut.onNotification({
      scope: 'channel',
      type: 'messageCreated',
      serverId,
      channelId: lobby,
      seq: 1,
    });
    await fanOut.onNotification({ scope: 'server', type: 'serverDeleted', serverId });
    await send(lobby, 2);

    await fanOut.onNotification({
      scope: 'channel',
      type: 'messageCreated',
      serverId,
      channelId: lobby,
      seq: 2,
    });

    expect(received).toEqual(['subscribed', 'messageCreated', 'serverDeleted']);
  });
});
