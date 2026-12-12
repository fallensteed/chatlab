import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { withoutRequestId, wiredWorld } from '../support/two-servers';

describe('tenancy between two servers', () => {
  const database = useTestDatabase();
  let world: Awaited<ReturnType<typeof wiredWorld>>;
  beforeEach(async () => {
    world = await wiredWorld(database.db);
  });
  afterEach(closeTestApps);

  async function twoServers() {
    const a = await world.serverWithFourRoles('alpha', 'public');
    const b = await world.serverWithFourRoles('beta', 'invite_only');
    const url = `/api/servers/${b.serverId}/channels`;
    const publicId = world.idOf(await world.call(b.people.owner, 'POST', url, { name: 'open' }));
    const secretId = world.idOf(
      await world.call(b.people.owner, 'POST', url, { name: 'secret', visibility: 'private' }),
    );
    return { a, b, publicId, secretId, outsider: a.people.owner };
  }

  it('answers a member of A exactly as for a random id on every server- and channel-class route of B', async () => {
    const { b, publicId, secretId, outsider } = await twoServers();
    const probes = (serverId: string, channelId: string, otherId: string) =>
      [
        ['GET', `/api/servers/${serverId}`],
        ['PATCH', `/api/servers/${serverId}`, { name: 'x' }],
        ['DELETE', `/api/servers/${serverId}`],
        ['GET', `/api/servers/${serverId}/members`],
        ['DELETE', `/api/servers/${serverId}/members/me`],
        ['GET', `/api/servers/${serverId}/invites`],
        ['POST', `/api/servers/${serverId}/invites`, {}],
        ['DELETE', `/api/servers/${serverId}/invites/${otherId}`],
        ['GET', `/api/servers/${serverId}/channels`],
        ['POST', `/api/servers/${serverId}/channels`, { name: 'x' }],
        ['PUT', `/api/servers/${serverId}/channel-order`, { channelIds: [channelId] }],
        ['GET', `/api/servers/${serverId}/private-channels`],
        ['POST', `/api/servers/${serverId}/private-channels/${channelId}/join`],
        ['PATCH', `/api/channels/${channelId}`, { name: 'x' }],
        ['DELETE', `/api/channels/${channelId}`],
        ['GET', `/api/channels/${channelId}/members`],
        ['PUT', `/api/channels/${channelId}/members/${otherId}`],
        ['DELETE', `/api/channels/${channelId}/members/me`],
        ['DELETE', `/api/channels/${channelId}/members/${otherId}`],
      ] as const;
    const call = async (probe: readonly [string, string, object?]) =>
      withoutRequestId(await world.call(outsider, probe[0], probe[1], probe[2]));

    for (const channelId of [publicId, secretId]) {
      const real = probes(b.serverId, channelId, b.inviteId);
      const random = probes(randomUUID(), randomUUID(), randomUUID());
      for (const [index, probe] of real.entries()) {
        const answer = JSON.parse(await call(probe)) as { status: number };
        expect(answer.status, `${probe[0]} ${probe[1]}`).toBe(404);
        const other = random[index] as readonly [string, string, object?];
        const expected = (await call(other)).replaceAll(other[1], probe[1]);
        expect(await call(probe), `${probe[0]} ${probe[1]}`).toBe(expected);
      }
    }
  });

  it('lists no row of B for a member of A', async () => {
    const { a, b, secretId, outsider } = await twoServers();
    const serverIds = JSON.stringify((await world.call(outsider, 'GET', '/api/servers')).body);
    const directory = JSON.stringify((await world.call(outsider, 'GET', '/api/directory')).body);
    const ownChannels = await world.call(outsider, 'GET', `/api/servers/${a.serverId}/channels`);
    const ownMembers = JSON.stringify(
      (await world.call(outsider, 'GET', `/api/servers/${a.serverId}/members`)).body,
    );
    const ownPrivate = await world.call(
      outsider,
      'GET',
      `/api/servers/${a.serverId}/private-channels`,
    );

    expect(serverIds).not.toContain(b.serverId);
    expect(directory).not.toContain(b.serverId);
    expect(JSON.stringify(ownChannels.body)).not.toContain(secretId);
    expect(ownMembers).not.toContain(b.people.owner);
    expect(ownMembers).not.toContain(b.people.member);
    expect(JSON.stringify(ownPrivate.body)).not.toContain(secretId);
  });
});
