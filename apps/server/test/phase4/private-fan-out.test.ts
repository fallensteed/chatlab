import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';
import type { OpenedSocket } from '../support/ws-client';

const KEY = '00000000-0000-4000-8000-000000000001';
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);
const typesOf = (socket: OpenedSocket): string[] => socket.frames.map((frame) => frame.type);

describe('server-scope fan-out around a private channel', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  /** ada owns the server; fay is an admin and eve a member, neither at first in the vault. */
  async function setup() {
    const ada = await world.signIn('ada');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    const tokens: Record<string, string> = { ada };
    for (const name of ['fay', 'eve', 'dan']) {
      tokens[name] = await world.signIn(name);
      await world.call(tokens[name] ?? '', 'POST', `/api/servers/${serverId}/join`);
    }
    await world.setRole(serverId, 'fay', 'admin');
    await world.setRole(serverId, 'dan', 'admin');
    return { serverId, tokens };
  }

  it('shows a private channel only to its ChannelMembers, never to a connected owner or admin', async () => {
    const { serverId, tokens } = await setup();
    const sockets = {
      ada: await world.connect(tokens['ada'] ?? ''),
      fay: await world.connect(tokens['fay'] ?? ''),
      eve: await world.connect(tokens['eve'] ?? ''),
    };
    const dan = tokens['dan'] ?? '';
    const eveId = await world.userId('eve');

    const vault = idOf(
      (
        await world.call(dan, 'POST', `/api/servers/${serverId}/channels`, {
          name: 'vault',
          visibility: 'private',
        })
      ).body,
    );
    await world.call(dan, 'PUT', `/api/channels/${vault}/members/${eveId}`);
    await expect.poll(() => sockets.eve.ofType('channelMemberAdded')).toHaveLength(1);
    sockets.eve.send({ type: 'subscribe', channels: [{ channelId: vault, lastSeq: null }] });
    await expect.poll(() => sockets.eve.ofType('subscribed')).toHaveLength(1);
    await world.call(dan, 'POST', `/api/channels/${vault}/messages`, { clientKey: KEY, body: 'x' });
    await world.call(dan, 'PATCH', `/api/channels/${vault}`, { name: 'vault2' });
    await world.call(dan, 'DELETE', `/api/channels/${vault}/members/${eveId}`);
    await world.call(dan, 'DELETE', `/api/channels/${vault}`);
    // A public control event proves delivery ran past all of the above.
    await world.call(dan, 'POST', `/api/servers/${serverId}/channels`, { name: 'lobby' });

    await expect.poll(() => sockets.ada.ofType('channelCreated')).toHaveLength(1);
    await expect.poll(() => sockets.fay.ofType('channelCreated')).toHaveLength(1);
    await expect.poll(() => sockets.eve.ofType('channelCreated')).toHaveLength(1);
    expect(typesOf(sockets.ada)).toEqual(['ready', 'channelCreated']);
    expect(typesOf(sockets.fay)).toEqual(['ready', 'channelCreated']);
    expect(typesOf(sockets.eve)).toEqual([
      'ready',
      'channelMemberAdded',
      'subscribed',
      'messageCreated',
      'channelUpdated',
      'channelMemberRemoved',
      'channelCreated', // only the public lobby; she joined the vault later
    ]);
  });

  it('delivers a public channel and a server rename to active members only', async () => {
    const { serverId, tokens } = await setup();
    const outsider = await world.signIn('zed');
    const member = await world.connect(tokens['eve'] ?? '');
    const stranger = await world.connect(outsider);

    await world.call(tokens['ada'] ?? '', 'PATCH', `/api/servers/${serverId}`, { name: 'Lab 2' });
    await world.call(tokens['ada'] ?? '', 'POST', `/api/servers/${serverId}/channels`, {
      name: 'lobby',
    });

    await expect.poll(() => typesOf(member)).toEqual(['ready', 'serverUpdated', 'channelCreated']);
    expect(member.ofType('serverUpdated')[0]?.payload).toEqual({
      server: { id: serverId, name: 'Lab 2', visibility: 'public' },
    });
    expect(typesOf(stranger)).toEqual(['ready']);
  });
});
