import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { withoutRequestId, wiredWorld, type MemberRole } from '../support/two-servers';

const ROLES: MemberRole[] = ['owner', 'admin', 'moderator', 'member'];

describe('private channel leak', () => {
  const database = useTestDatabase();
  let world: Awaited<ReturnType<typeof wiredWorld>>;
  beforeEach(async () => {
    world = await wiredWorld(database.db);
  });
  afterEach(closeTestApps);

  /** Four roles; the owner creates the private channel "vault" and then leaves it, so nobody is in it. */
  async function setup() {
    const s = await world.serverWithFourRoles('lab', 'public');
    const channelsUrl = `/api/servers/${s.serverId}/channels`;
    const create = (name: string, visibility?: string) =>
      world.call(s.people.owner, 'POST', channelsUrl, { name, ...(visibility && { visibility }) });
    const first = world.idOf(await create('first'));
    const vault = world.idOf(await create('vault', 'private'));
    const last = world.idOf(await create('last'));
    await world.call(s.people.owner, 'DELETE', `/api/channels/${vault}/members/me`);
    return { ...s, channelsUrl, create, first, vault, last };
  }

  it.each(ROLES)(
    'answers %s without a ChannelMember row as for a missing id on every channel route',
    async (role) => {
      const { serverId, people, vault } = await setup();
      const caller = people[role];
      const probes = (channelId: string, otherId: string) =>
        [
          ['PATCH', `/api/channels/${channelId}`, { name: 'x' }],
          ['DELETE', `/api/channels/${channelId}`],
          ['GET', `/api/channels/${channelId}/members`],
          ['PUT', `/api/channels/${channelId}/members/${otherId}`],
          ['DELETE', `/api/channels/${channelId}/members/me`],
          ['DELETE', `/api/channels/${channelId}/members/${otherId}`],
        ] as const;
      const missing = randomUUID();
      const target = await world.userId(people.member);
      const real = probes(vault, target);
      const random = probes(missing, target);

      for (const [index, probe] of real.entries()) {
        const other = random[index] as readonly [string, string, object?];
        const answer = await world.call(caller, probe[0], probe[1], probe[2]);
        const expected = await world.call(caller, other[0], other[1], other[2]);
        expect(withoutRequestId(answer), `${probe[0]} ${probe[1]}`).toBe(
          withoutRequestId(expected),
        );
        expect(answer.status).toBe(404);
      }
      const joinUrl = (id: string) => `/api/servers/${serverId}/private-channels/${id}/join`;
      const join = await world.call(caller, 'POST', joinUrl(vault));
      const joinMissing = await world.call(caller, 'POST', joinUrl(missing));
      // Owner oversight is deliberate (ADR-015): the owner may join a private channel from the directory.
      if (role === 'owner') expect(join.status).toBe(201);
      else expect(withoutRequestId(join)).toBe(withoutRequestId(joinMissing));
    },
  );

  it('omits the hidden channel from channel.list, with no position field, and keeps the list identical around it', async () => {
    const { channelsUrl, people, create, first, last } = await setup();
    const before = (await world.call(people.member, 'GET', channelsUrl)).body;
    // The vault already exists between first and last; compare with a list taken after a second hidden one.
    await create('vault-two', 'private');
    const after = (await world.call(people.member, 'GET', channelsUrl)).body;
    const items = (after?.['items'] ?? []) as Record<string, unknown>[];

    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    expect(items.map((item) => item['id'])).toEqual([first, last]);
    expect(
      items.every((item) => !Object.keys(item).some((key) => /pos|order|rank/i.test(key))),
    ).toBe(true);
  });

  it('keeps the visible list identical after a reorder that includes only visible channels', async () => {
    const { channelsUrl, people, first, last } = await setup();
    const reorder = await world.call(
      people.owner,
      'PUT',
      channelsUrl.replace('/channels', '/channel-order'),
      { channelIds: [last, first] },
    );
    const listed = await world.call(people.member, 'GET', channelsUrl);

    expect(reorder.status).toBe(200);
    expect(JSON.stringify(reorder.body)).toBe(JSON.stringify(listed.body));
    expect((listed.body?.['items'] as { id: string }[]).map((item) => item.id)).toEqual([
      last,
      first,
    ]);
  });

  it('answers a reorder naming a hidden id exactly as one naming a random id', async () => {
    const { serverId, people, first, vault } = await setup();
    const url = `/api/servers/${serverId}/channel-order`;
    const hidden = await world.call(people.admin, 'PUT', url, { channelIds: [first, vault] });
    const random = await world.call(people.admin, 'PUT', url, {
      channelIds: [first, randomUUID()],
    });

    expect(hidden.status).not.toBe(403);
    expect(withoutRequestId(hidden)).toBe(withoutRequestId(random));
  });

  it('holds no channel id in a name CONFLICT body', async () => {
    const { channelsUrl, people, vault } = await setup();
    const clash = await world.call(people.owner, 'POST', channelsUrl, { name: 'vault' });

    expect(clash.status).toBe(409);
    expect(JSON.stringify(clash.body)).not.toContain(vault);
  });
});
