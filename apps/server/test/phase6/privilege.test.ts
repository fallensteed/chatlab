import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { buildFixture, ROLES, type Fixture, type Role } from './fixture';
import { membership } from '../../src/modules/servers/adapters/schema';

const FORBIDDEN = { status: 403, body: { error: { code: 'FORBIDDEN' } } };
const NOT_FOUND = { status: 404, body: { error: { code: 'NOT_FOUND' } } };

describe('privilege boundaries', () => {
  const database = useTestDatabase();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await buildFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  async function roleOf(serverId: string, userId: string): Promise<string | undefined> {
    const [row] = await database.db
      .select()
      .from(membership)
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, userId)));
    return row?.state === 'active' ? row.role : `(${String(row?.state)})`;
  }

  describe('app routes', () => {
    it.each(ROLES)('answer FORBIDDEN to a server %s who is not an app admin', async (role) => {
      const a = await fixture.serverWithRoles('alpha');
      const caller = a.people[role];
      const target = a.people.member;
      const routes: [string, string, object?][] = [
        ['GET', '/api/admin/users'],
        ['POST', `/api/admin/users/${target.id}/disable`],
        ['POST', `/api/admin/users/${target.id}/enable`],
        ['GET', '/api/admin/servers'],
        ['POST', `/api/admin/servers/${a.serverId}/disable`],
        ['POST', `/api/admin/servers/${a.serverId}/enable`],
        ['DELETE', `/api/admin/servers/${a.serverId}`],
        ['GET', '/api/admin/settings'],
        ['PATCH', '/api/admin/settings', { serverCreation: 'app_admins' }],
        ['GET', '/api/admin/audit'],
      ];

      for (const [method, url, payload] of routes) {
        const reply = await fixture.world.call(caller.token, method, url, payload);
        expect(reply, `${method} ${url}`).toMatchObject(FORBIDDEN);
      }

      expect((await fixture.world.call(target.token, 'GET', '/api/me')).status).toBe(200);
      expect(
        (await fixture.world.call(target.token, 'GET', `/api/servers/${a.serverId}`)).status,
      ).toBe(200);
    });
  });

  describe('a server admin acting on another server', () => {
    it('gets NOT_FOUND on every server- and channel-class route of that server', async () => {
      const a = await fixture.serverWithRoles('alpha');
      const b = await fixture.serverWithRoles('beta');
      const outsider = a.people.admin;
      const S = `/api/servers/${b.serverId}`;
      const channel = (id: string) => `/api/channels/${id}`;
      const routes: [string, string, object?][] = [
        ['GET', S],
        ['PATCH', S, { name: 'renamed' }],
        ['DELETE', S],
        ['GET', `${S}/members`],
        ['DELETE', `${S}/members/me`],
        ['PATCH', `${S}/members/${b.people.member.id}`, { role: 'moderator' }],
        ['DELETE', `${S}/members/${b.people.member.id}`],
        ['GET', `${S}/bans`],
        ['PUT', `${S}/bans/${b.people.member.id}`, { reason: 'x' }],
        ['DELETE', `${S}/bans/${b.people.member.id}`],
        ['GET', `${S}/invites`],
        ['POST', `${S}/invites`, {}],
        ['DELETE', `${S}/invites/${b.inviteId}`],
        ['GET', `${S}/audit`],
        ['GET', `${S}/channels`],
        ['POST', `${S}/channels`, { name: 'x' }],
        ['PUT', `${S}/channel-order`, { channelIds: [b.publicChannelId] }],
        ['GET', `${S}/private-channels`],
        ['POST', `${S}/private-channels/${b.privateChannelId}/join`],
        ...[b.publicChannelId, b.privateChannelId].flatMap((id): [string, string, object?][] => [
          ['PATCH', channel(id), { name: 'renamed' }],
          ['DELETE', channel(id)],
          ['GET', `${channel(id)}/members`],
          ['PUT', `${channel(id)}/members/${b.people.member.id}`],
          ['DELETE', `${channel(id)}/members/${b.people.member.id}`],
          ['DELETE', `${channel(id)}/members/me`],
          ['GET', `${channel(id)}/messages`],
        ]),
      ];

      for (const [method, url, payload] of routes) {
        const reply = await fixture.world.call(outsider.token, method, url, payload);
        expect(reply, `${method} ${url}`).toMatchObject(NOT_FOUND);
      }

      const intact = await fixture.world.call(b.people.owner.token, 'GET', S);
      expect(intact.body).toMatchObject({ name: 'beta', myRole: 'owner' });
      expect(await roleOf(b.serverId, b.people.member.id)).toBe('member');
    });

    it('is also NOT_FOUND for a random server id, so ids of real servers leak nothing', async () => {
      const a = await fixture.serverWithRoles('alpha');

      const reply = await fixture.world.call(
        a.people.admin.token,
        'GET',
        `/api/servers/${randomUUID()}/bans`,
      );

      expect(reply).toMatchObject(NOT_FOUND);
    });
  });

  describe('raising your own role', () => {
    const grants: Record<Role, Role[]> = {
      owner: ['owner', 'admin'],
      admin: ['owner', 'admin'],
      moderator: ['owner', 'admin', 'moderator'],
      member: ['owner', 'admin', 'moderator', 'member'],
    };

    it.each(ROLES)('is refused for a %s, whatever role they ask for', async (role) => {
      const a = await fixture.serverWithRoles('alpha');
      const me = a.people[role];

      for (const wanted of grants[role]) {
        const reply = await fixture.world.call(
          me.token,
          'PATCH',
          `/api/servers/${a.serverId}/members/${me.id}`,
          { role: wanted },
        );
        expect(reply, `${role} asks for ${wanted}`).toMatchObject(FORBIDDEN);
      }

      expect(await roleOf(a.serverId, me.id)).toBe(role);
    });

    it('cannot be done by promoting someone to the caller own rank or above', async () => {
      const a = await fixture.serverWithRoles('alpha');
      const call = (who: Role, target: Role, role: Role) =>
        fixture.world.call(
          a.people[who].token,
          'PATCH',
          `/api/servers/${a.serverId}/members/${a.people[target].id}`,
          { role },
        );

      expect(await call('admin', 'member', 'admin')).toMatchObject(FORBIDDEN);
      expect(await call('admin', 'member', 'owner')).toMatchObject(FORBIDDEN);
      expect(await call('admin', 'owner', 'member')).toMatchObject(FORBIDDEN);
      expect(await roleOf(a.serverId, a.people.member.id)).toBe('member');
      expect(await roleOf(a.serverId, a.people.owner.id)).toBe('owner');
    });
  });

  describe('the last owner', () => {
    it('cannot leave: LAST_OWNER, and the server keeps its owner', async () => {
      const a = await fixture.serverWithRoles('alpha');

      const reply = await fixture.world.call(
        a.people.owner.token,
        'DELETE',
        `/api/servers/${a.serverId}/members/me`,
      );

      expect(reply).toMatchObject({ status: 409, body: { error: { code: 'LAST_OWNER' } } });
      expect(await roleOf(a.serverId, a.people.owner.id)).toBe('owner');
    });

    it('cannot be removed or banned by themselves or by an admin', async () => {
      const a = await fixture.serverWithRoles('alpha');
      const base = `/api/servers/${a.serverId}`;
      const owner = a.people.owner;
      const attempts = [
        [owner, 'DELETE', `${base}/members/${owner.id}`],
        [owner, 'PUT', `${base}/bans/${owner.id}`],
        [a.people.admin, 'DELETE', `${base}/members/${owner.id}`],
        [a.people.admin, 'PUT', `${base}/bans/${owner.id}`],
        [a.people.moderator, 'DELETE', `${base}/members/${owner.id}`],
      ] as const;

      for (const [who, method, url] of attempts) {
        const reply = await fixture.world.call(who.token, method, url);
        expect(reply, `${who.name} ${method} ${url}`).toMatchObject(FORBIDDEN);
      }

      expect(await roleOf(a.serverId, owner.id)).toBe('owner');
    });

    it('may leave once another owner exists', async () => {
      const a = await fixture.serverWithRoles('alpha');
      await fixture.world.call(
        a.people.owner.token,
        'PATCH',
        `/api/servers/${a.serverId}/members/${a.people.admin.id}`,
        { role: 'owner' },
      );

      const reply = await fixture.world.call(
        a.people.owner.token,
        'DELETE',
        `/api/servers/${a.serverId}/members/me`,
      );

      expect(reply.status).toBe(204);
      expect(await roleOf(a.serverId, a.people.admin.id)).toBe('owner');
    });
  });
});
