import { createServerEventSource } from '../../src/modules/realtime/adapters/server-events-source';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RealtimeEvent } from '@chatlab/contracts';
import { createChannelAccessChecker } from '../../src/modules/realtime/adapters/channel-access';
import { createFanOut, type FanOut } from '../../src/modules/realtime/adapters/fan-out';
import { serveSocket, type SessionSocket } from '../../src/modules/realtime/http/socket-session';
import { appUser } from '../../src/modules/identity';
import { createReadStateReader } from '../../src/modules/messaging';
import type { Caller } from '../../src/modules/servers';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';

const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const BATCH_PLUS = 205;
const STAMP = { id: '00000000-0000-4000-8000-000000000001', at: '2026-01-01T00:00:00.000Z' };

describe('fan-out edges', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  const callerOf = (userId: string): Caller => ({
    userId,
    displayName: 'x',
    userStatus: 'active',
    isAppAdmin: false,
    requestId: 'test',
  });
  const newFanOut = (): FanOut =>
    createFanOut({
      timeline: world.messaging.timeline,
      access: createChannelAccessChecker(database.db),
      serverEvents: createServerEventSource(database.db),
      readState: createReadStateReader(database.db),
      maxReplay: 1000,
      maxSubscriptions: 10,
      stamp: () => STAMP,
    });

  async function lobbyOf(ada: string) {
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    return idOf(
      (await world.call(ada, 'POST', `/api/servers/${serverId}/channels`, { name: 'lobby' })).body,
    );
  }

  it('replays more than one batch of events in order and once', { timeout: 90_000 }, async () => {
    const ada = await world.signIn('ada');
    const lobby = await lobbyOf(ada);
    for (let n = 1; n <= BATCH_PLUS; n += 1) {
      await world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
        clientKey: keyOf(n),
        body: 'm',
      });
    }
    const fanOut = newFanOut();
    const seqs: (number | null)[] = [];
    fanOut.attach({
      id: 'tab',
      caller: callerOf(await world.userId('ada')),
      sessionId: 'session',
      close: () => undefined,
      send: (frame) => seqs.push(frame.seq),
    });

    await fanOut.subscribe('tab', [{ channelId: lobby, lastSeq: 0 }]);

    expect(seqs).toEqual([...Array.from({ length: BATCH_PLUS }, (_, i) => i + 1), null]);
  });

  it('answers FORBIDDEN to a disabled user and ignores unrelated or incomplete references', async () => {
    const ada = await world.signIn('ada');
    const lobby = await lobbyOf(ada);
    await database.db
      .update(appUser)
      .set({ status: 'disabled' })
      .where(eq(appUser.displayName, 'ada'));
    const sent: RealtimeEvent[] = [];
    const fanOut = newFanOut();
    const caller = { ...callerOf(await world.userId('ada')), userStatus: 'disabled' as const };
    fanOut.attach({
      id: 'tab',
      caller,
      sessionId: 'session',
      close: () => undefined,
      send: (frame) => sent.push(frame),
    });

    await fanOut.subscribe('tab', [{ channelId: lobby, lastSeq: null }]);
    await fanOut.subscribe('gone', [{ channelId: lobby, lastSeq: null }]);
    await fanOut.onNotification({ scope: 'user', type: 'readStateUpdated' });
    await fanOut.onNotification({
      scope: 'user',
      type: 'readStateUpdated',
      userId: caller.userId,
      channelId: lobby,
    });
    await fanOut.onNotification({ scope: 'server', type: 'serverUpdated' });
    await fanOut.onNotification({
      scope: 'channel',
      type: 'messageCreated',
      channelId: lobby,
      seq: 1,
    });
    fanOut.unsubscribe('tab', [lobby]);
    fanOut.detach('tab');

    expect(sent.map((frame) => frame.payload)).toMatchObject([
      { code: 'FORBIDDEN' },
      { lastReadSeq: 0 },
    ]);
  });

  it('closes the socket with 1011 when a subscribe fails', async () => {
    const closes: (number | undefined)[] = [];
    const handlers: Record<string, (data?: Buffer) => void> = {};
    const socket: SessionSocket = {
      readyState: 1,
      bufferedAmount: 0,
      send: () => undefined,
      close: (code?: number) => closes.push(code),
      ping: () => undefined,
      terminate: () => undefined,
      on: (event: string, listener: (data?: Buffer) => void) => {
        handlers[event] = listener;
        return socket;
      },
    } as unknown as SessionSocket;
    const failing = {
      ...newFanOut(),
      subscribe: () => Promise.reject(new Error('database down')),
    };
    const log = { error: () => undefined, warn: () => undefined } as never;
    serveSocket(socket, callerOf(await world.userId('ada')), 'req', log, {
      fanOut: failing,
      sessionId: 'session',
      isSessionUsable: () => Promise.resolve(true),
      framesPerMinute: 10,
      now: () => new Date(),
      stamp: () => STAMP,
      connectionId: 'tab',
    });

    handlers['message']?.(
      Buffer.from(
        JSON.stringify({ type: 'subscribe', channels: [{ channelId: keyOf(1), lastSeq: null }] }),
      ),
    );
    handlers['error']?.(undefined);

    await expect.poll(() => closes).toEqual([1011]);
  });
});
