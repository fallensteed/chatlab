import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSender,
  MAX_BUFFERED_BYTES,
  watchLiveness,
  type GuardedSocket,
} from '../../../src/modules/realtime/http/socket-guards';
import { appUser } from '../../../src/modules/identity';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { messagingWorld, type MessagingWorld } from '../../support/messaging-world';
import { refusedUpgrade } from '../../support/ws-client';

const RANDOM_ID = '00000000-0000-4000-8000-0000000000ff';
const OVER_LIMIT_BYTES = 16 * 1024 + 1;
const SILENCE_MS = 90_000;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);

describe('realtime gateway', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  const start = async (limits = {}) => {
    world = await messagingWorld(database, (bus) => bus, 100, limits);
  };
  afterEach(async () => {
    vi.useRealTimers();
    await world.stop();
    await closeTestApps();
  });

  /** ada owns "Lab" with a public "lobby" and a private "vault"; bob is a plain member. */
  async function setup() {
    const ada = await world.signIn('ada');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    const bob = await world.signIn('bob');
    await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
    const channels = `/api/servers/${serverId}/channels`;
    const lobby = idOf((await world.call(ada, 'POST', channels, { name: 'lobby' })).body);
    const vault = idOf(
      (await world.call(ada, 'POST', channels, { name: 'vault', visibility: 'private' })).body,
    );
    return { ada, bob, lobby, vault };
  }

  describe('upgrade', () => {
    beforeEach(() => start());

    it('answers ready to a signed-in user from the public origin', async () => {
      const { ada } = await setup();

      const socket = await world.connect(ada);

      expect(socket.frames[0]).toMatchObject({
        type: 'ready',
        payload: { userId: await world.userId('ada'), heartbeatSeconds: 30 },
      });
      socket.close();
    });

    it('refuses a request without a session cookie with 401 and opens no socket', async () => {
      const { ada } = await setup();

      const refusal = await refusedUpgrade(world.connect(ada, { anonymous: true }));

      expect(refusal.status).toBe(401);
      expect(refusal.body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    });

    it('refuses a foreign Origin with ORIGIN_REJECTED', async () => {
      const { ada } = await setup();

      const refusal = await refusedUpgrade(world.connect(ada, { origin: 'https://evil.example' }));

      expect(refusal.status).toBe(403);
      expect(refusal.body).toMatchObject({ error: { code: 'ORIGIN_REJECTED' } });
    });

    it('refuses a disabled user', async () => {
      const { bob } = await setup();
      await database.db
        .update(appUser)
        .set({ status: 'disabled' })
        .where(eq(appUser.displayName, 'bob'));

      const refusal = await refusedUpgrade(world.connect(bob));

      expect(refusal).toMatchObject({ status: 403, body: { error: { code: 'USER_DISABLED' } } });
    });
  });

  describe('subscribe', () => {
    beforeEach(() => start());

    it('answers subscribeDenied NOT_FOUND alike for a hidden private, a missing and a foreign channel', async () => {
      const { bob, vault } = await setup();
      const outsider = await world.signIn('eve');
      const socket = await world.connect(bob);
      const eve = await world.connect(outsider);

      socket.send({
        type: 'subscribe',
        channels: [
          { channelId: vault, lastSeq: null },
          { channelId: RANDOM_ID, lastSeq: null },
        ],
      });
      eve.send({ type: 'subscribe', channels: [{ channelId: vault, lastSeq: null }] });

      await expect.poll(() => socket.ofType('subscribeDenied')).toHaveLength(2);
      await expect.poll(() => eve.ofType('subscribeDenied')).toHaveLength(1);
      const denials = [...socket.ofType('subscribeDenied'), ...eve.ofType('subscribeDenied')];
      expect(denials.map((frame) => frame.payload)).toMatchObject([
        { channelId: vault, code: 'NOT_FOUND' },
        { channelId: RANDOM_ID, code: 'NOT_FOUND' },
        { channelId: vault, code: 'NOT_FOUND' },
      ]);
    });

    it('answers subscribed with the channel seq for a member and honours unsubscribe', async () => {
      const { ada, bob, lobby } = await setup();
      const socket = await world.connect(bob);

      socket.send({ type: 'subscribe', channels: [{ channelId: lobby, lastSeq: null }] });
      await expect.poll(() => socket.ofType('subscribed')).toHaveLength(1);
      socket.send({ type: 'unsubscribe', channelIds: [lobby] });
      socket.send({ type: 'ping', nonce: 'barrier' });
      await expect.poll(() => socket.ofType('pong')).toHaveLength(1);
      await world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
        clientKey: RANDOM_ID,
        body: 'hi',
      });

      expect(socket.ofType('subscribed')[0]?.payload).toEqual({ channelId: lobby, lastSeq: 0 });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(socket.ofType('messageCreated')).toHaveLength(0);
    });

    it('refuses subscriptions beyond the per-socket maximum', async () => {
      await world.stop();
      await start({ maxSubscriptions: 1 });
      const { bob, lobby, vault } = await setup();
      const socket = await world.connect(bob);

      socket.send({
        type: 'subscribe',
        channels: [
          { channelId: lobby, lastSeq: null },
          { channelId: vault, lastSeq: null },
        ],
      });

      await expect.poll(() => socket.ofType('subscribed')).toHaveLength(1);
      expect(socket.ofType('subscribeDenied')[0]?.payload).toMatchObject({ channelId: vault });
    });
  });

  describe('frames', () => {
    beforeEach(() => start({ framesPerMinute: 4 }));

    it('answers a ping with the same nonce, also when the frame arrives in fragments', async () => {
      const { ada } = await setup();
      const socket = await world.connect(ada);

      socket.send({ type: 'ping', nonce: 'one' });
      socket.raw.send('{"type":"ping",', { fin: false });
      socket.raw.send('"nonce":"two"}', { fin: true });

      await expect.poll(() => socket.ofType('pong')).toHaveLength(2);
      expect(socket.ofType('pong').map((frame) => frame.payload)).toEqual([
        { nonce: 'one' },
        { nonce: 'two' },
      ]);
    });

    it('answers errorEvent VALIDATION_FAILED to text that is not a frame and to unknown keys', async () => {
      const { ada } = await setup();
      const socket = await world.connect(ada);

      socket.raw.send('not json');
      socket.send({ type: 'ping', nonce: 'x', extra: true });

      await expect.poll(() => socket.ofType('error')).toHaveLength(2);
      expect(socket.ofType('error').map((frame) => frame.payload)).toMatchObject([
        { code: 'VALIDATION_FAILED' },
        { code: 'VALIDATION_FAILED' },
      ]);
    });

    it('ignores a typing frame while still counting it', async () => {
      const { ada, lobby } = await setup();
      const socket = await world.connect(ada);

      socket.send({ type: 'typing', channelId: lobby });
      socket.send({ type: 'ping', nonce: 'after' });

      await expect.poll(() => socket.ofType('pong')).toHaveLength(1);
      expect(socket.ofType('error')).toHaveLength(0);
    });

    it('answers errorEvent RATE_LIMITED for frames beyond the limit and ignores them', async () => {
      const { ada } = await setup();
      const socket = await world.connect(ada);

      for (let n = 0; n < 6; n += 1) socket.send({ type: 'ping', nonce: String(n) });

      await expect.poll(() => socket.ofType('error')).toHaveLength(2);
      expect(socket.ofType('pong')).toHaveLength(4);
      expect(socket.ofType('error')[0]?.payload).toMatchObject({ code: 'RATE_LIMITED' });
    });

    it('closes a socket that sends a frame over 16 KiB with code 1009', async () => {
      const { ada } = await setup();
      const socket = await world.connect(ada);

      socket.raw.send('x'.repeat(OVER_LIMIT_BYTES));

      expect(await socket.closed).toBe(1009);
    });
  });

  describe('connection limits', () => {
    it('refuses the 11th open socket of a user with 429 RATE_LIMITED', async () => {
      await start();
      const { ada } = await setup();
      const sockets = [];
      for (let n = 0; n < 10; n += 1) sockets.push(await world.connect(ada));

      const refusal = await refusedUpgrade(world.connect(ada));

      expect(refusal).toMatchObject({ status: 429, body: { error: { code: 'RATE_LIMITED' } } });
      sockets[0]?.close();
      await sockets[0]?.closed;
      const reopened = await world.connect(ada);
      expect(reopened.ofType('ready')).toHaveLength(1);
      for (const socket of sockets) socket.close();
    });

    it('refuses upgrades beyond the per-minute limit with 429', async () => {
      await start({ upgradesPerMinute: 2 });
      const { ada } = await setup();
      (await world.connect(ada)).close();
      (await world.connect(ada)).close();

      const refusal = await refusedUpgrade(world.connect(ada));

      expect(refusal.status).toBe(429);
    });
  });

  describe('liveness', () => {
    beforeEach(() => start());

    it('closes a socket that stays silent for 75 seconds', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
      const { ada } = await setup();
      const socket = await world.connect(ada, { silent: true });

      await vi.advanceTimersByTimeAsync(SILENCE_MS);

      await socket.closed;
      expect(socket.raw.readyState).toBe(socket.raw.CLOSED);
    });

    it('keeps a socket that answers pings', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
      const { ada } = await setup();
      const socket = await world.connect(ada);

      for (let tick = 0; tick < 4; tick += 1) await vi.advanceTimersByTimeAsync(30_000);

      expect(socket.raw.readyState).toBe(socket.raw.OPEN);
      socket.close();
    });
  });
});

describe('socket guards', () => {
  function fakeSocket(overrides: Partial<GuardedSocket> = {}) {
    const calls: string[] = [];
    const socket: GuardedSocket = {
      readyState: 1,
      bufferedAmount: 0,
      send: () => calls.push('send'),
      close: (code) => calls.push(`close ${String(code)}`),
      ping: () => calls.push('ping'),
      terminate: () => calls.push('terminate'),
      ...overrides,
    };
    return { socket, calls };
  }
  const frame = { type: 'pong' } as never;

  it('closes with 1013 instead of sending when more than 1 MiB is waiting', () => {
    const { socket, calls } = fakeSocket({ bufferedAmount: MAX_BUFFERED_BYTES + 1 });

    createSender(socket)(frame);

    expect(calls).toEqual(['close 1013']);
  });

  it('sends nothing to a socket that is not open', () => {
    const { socket, calls } = fakeSocket({ readyState: 3 });

    createSender(socket)(frame);

    expect(calls).toEqual([]);
  });

  it('sends the frame as JSON to an open socket', () => {
    const { socket, calls } = fakeSocket();

    createSender(socket)(frame);

    expect(calls).toEqual(['send']);
  });

  it('pings while the client is heard and terminates once it has been silent for 75 s', () => {
    vi.useFakeTimers();
    const { socket, calls } = fakeSocket();
    const liveness = watchLiveness(socket, () => new Date());

    vi.advanceTimersByTime(30_000);
    liveness.heardFromClient();
    vi.advanceTimersByTime(30_000);
    vi.advanceTimersByTime(30_000);
    vi.advanceTimersByTime(30_000);
    liveness.stop();
    vi.advanceTimersByTime(60_000);
    vi.useRealTimers();

    expect(calls).toEqual(['ping', 'ping', 'ping', 'terminate']);
  });
});
