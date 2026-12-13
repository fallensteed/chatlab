import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { buildFixture, idOf, type Fixture, type Person, type ServerFixture } from './fixture';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { membership } from '../../src/modules/servers/adapters/schema';

type Reply = { status: number; body: Record<string, unknown> | null };

interface Expected {
  actor: Person;
  serverId: string | null;
  targetType: string;
  /** Null where the entry has no single row to point at (app settings). */
  targetId: string | null;
  /** For 'membership' targets: whose membership row the entry must name. */
  membershipOf?: Person;
  channelId?: string;
  before?: unknown;
  after?: unknown;
}

interface Prepared {
  act: () => Promise<Reply>;
  expected: (reply: Reply) => Expected;
}

interface Scenario {
  action: string;
  /** Arranges the world, then returns the one call under test and the entry it must write. */
  prepare(a: ServerFixture, f: Fixture): Prepared | Promise<Prepared>;
}

describe('every audited admin action writes exactly one entry', () => {
  const database = useTestDatabase();
  let fixture: Fixture;
  beforeEach(async () => {
    fixture = await buildFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const call = (who: Person, method: string, url: string, payload?: object) =>
    fixture.world.call(who.token, method, url, payload);
  const base = (a: ServerFixture) => `/api/servers/${a.serverId}`;
  const root = (): Promise<Person> => fixture.stranger('root');
  async function appAdmin(): Promise<Person> {
    const who = await root();
    await fixture.world.makeAppAdmin(who.name);
    return who;
  }
  const fixed = (expected: Expected) => () => expected;
  async function membershipId(serverId: string | null, who: Person): Promise<string | undefined> {
    const rows = await database.db.select().from(membership);
    return rows.find((row) => row.serverId === serverId && row.userId === who.id)?.id;
  }

  const scenarios: Scenario[] = [
    {
      action: 'server.create',
      async prepare(_a, f) {
        const who = await f.stranger('founder');
        return {
          act: () => call(who, 'POST', '/api/servers', { name: 'New', visibility: 'public' }),
          expected: (reply) => ({
            actor: who,
            serverId: idOf(reply),
            targetType: 'server',
            targetId: idOf(reply),
            after: { name: 'New', visibility: 'public' },
          }),
        };
      },
    },
    {
      action: 'member.join',
      async prepare(_a, f) {
        const owner = await f.stranger('pub-owner');
        const pub = idOf(
          await call(owner, 'POST', '/api/servers', { name: 'Pub', visibility: 'public' }),
        );
        const joiner = await f.stranger('joiner');
        return {
          act: () => call(joiner, 'POST', `/api/servers/${pub}/join`),
          expected: fixed({
            actor: joiner,
            serverId: pub,
            targetType: 'membership',
            targetId: null,
            membershipOf: joiner,
            after: { role: 'member', userId: joiner.id },
          }),
        };
      },
    },
    {
      action: 'invite.accept',
      async prepare(a, f) {
        const joiner = await f.stranger('joiner');
        return {
          act: () => call(joiner, 'POST', '/api/invites/accept', { code: a.inviteCode }),
          expected: fixed({
            actor: joiner,
            serverId: a.serverId,
            targetType: 'invite',
            targetId: a.inviteId,
          }),
        };
      },
    },
    {
      action: 'invite.create',
      prepare(a) {
        return {
          act: () => call(a.people.admin, 'POST', `${base(a)}/invites`, { maxUses: 5 }),
          expected: (reply) => ({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'invite',
            targetId: idOf(reply),
          }),
        };
      },
    },
    {
      action: 'invite.revoke',
      prepare(a) {
        return {
          act: () => call(a.people.admin, 'DELETE', `${base(a)}/invites/${a.inviteId}`),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'invite',
            targetId: a.inviteId,
          }),
        };
      },
    },
    {
      action: 'member.updateRole',
      prepare(a) {
        const target = a.people.member;
        return {
          act: () =>
            call(a.people.owner, 'PATCH', `${base(a)}/members/${target.id}`, { role: 'moderator' }),
          expected: fixed({
            actor: a.people.owner,
            serverId: a.serverId,
            targetType: 'membership',
            targetId: null,
            membershipOf: target,
            before: { role: 'member' },
            after: { role: 'moderator' },
          }),
        };
      },
    },
    {
      action: 'member.leave',
      prepare(a) {
        const who = a.people.member;
        return {
          act: () => call(who, 'DELETE', `${base(a)}/members/me`),
          expected: fixed({
            actor: who,
            serverId: a.serverId,
            targetType: 'membership',
            targetId: null,
            membershipOf: who,
            before: { role: 'member' },
          }),
        };
      },
    },
    {
      action: 'member.remove',
      prepare(a) {
        const target = a.people.member;
        return {
          act: () => call(a.people.moderator, 'DELETE', `${base(a)}/members/${target.id}`),
          expected: fixed({
            actor: a.people.moderator,
            serverId: a.serverId,
            targetType: 'membership',
            targetId: null,
            membershipOf: target,
            before: { role: 'member' },
          }),
        };
      },
    },
    {
      action: 'member.ban',
      prepare(a) {
        const target = a.people.member;
        return {
          act: () =>
            call(a.people.admin, 'PUT', `${base(a)}/bans/${target.id}`, { reason: 'spam' }),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'membership',
            targetId: null,
            membershipOf: target,
            before: { state: 'active' },
            after: { reason: 'spam' },
          }),
        };
      },
    },
    {
      action: 'member.unban',
      async prepare(a) {
        const target = a.people.member;
        await call(a.people.admin, 'PUT', `${base(a)}/bans/${target.id}`, {});
        return {
          act: () => call(a.people.admin, 'DELETE', `${base(a)}/bans/${target.id}`),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'membership',
            targetId: null,
            membershipOf: target,
          }),
        };
      },
    },
    {
      action: 'server.update',
      prepare(a) {
        return {
          act: () => call(a.people.admin, 'PATCH', base(a), { name: 'Renamed' }),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'server',
            targetId: a.serverId,
            before: { name: 'alpha' },
            after: { name: 'Renamed' },
          }),
        };
      },
    },
    {
      action: 'server.delete',
      prepare(a) {
        return {
          act: () => call(a.people.owner, 'DELETE', base(a)),
          expected: fixed({
            actor: a.people.owner,
            serverId: a.serverId,
            targetType: 'server',
            targetId: a.serverId,
          }),
        };
      },
    },
    {
      action: 'channel.create',
      prepare(a) {
        return {
          act: () =>
            call(a.people.admin, 'POST', `${base(a)}/channels`, { name: 'news', topic: 't' }),
          expected: (reply) => ({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: idOf(reply),
            channelId: idOf(reply),
            after: { name: 'news', topic: 't', visibility: 'public' },
          }),
        };
      },
    },
    {
      action: 'channel.update',
      prepare(a) {
        return {
          act: () =>
            call(a.people.admin, 'PATCH', `/api/channels/${a.publicChannelId}`, { name: 'open2' }),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: a.publicChannelId,
            channelId: a.publicChannelId,
            before: { name: 'open' },
            after: { name: 'open2' },
          }),
        };
      },
    },
    {
      action: 'channel.delete',
      prepare(a) {
        return {
          act: () => call(a.people.admin, 'DELETE', `/api/channels/${a.publicChannelId}`),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: a.publicChannelId,
            channelId: a.publicChannelId,
            before: { name: 'open' },
          }),
        };
      },
    },
    {
      action: 'channel.reorder',
      prepare(a) {
        return {
          act: () =>
            call(a.people.admin, 'PUT', `${base(a)}/channel-order`, {
              channelIds: [a.publicChannelId],
            }),
          expected: fixed({
            actor: a.people.admin,
            serverId: a.serverId,
            targetType: 'server',
            targetId: a.serverId,
          }),
        };
      },
    },
    {
      action: 'channelMember.add',
      prepare(a) {
        const target = a.people.member;
        const url = `/api/channels/${a.privateChannelId}/members/${target.id}`;
        return {
          act: () => call(a.people.owner, 'PUT', url),
          expected: fixed({
            actor: a.people.owner,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: a.privateChannelId,
            channelId: a.privateChannelId,
            after: { userId: target.id },
          }),
        };
      },
    },
    {
      action: 'channelMember.remove',
      async prepare(a) {
        const target = a.people.member;
        const url = `/api/channels/${a.privateChannelId}/members/${target.id}`;
        await call(a.people.owner, 'PUT', url);
        return {
          act: () => call(a.people.owner, 'DELETE', url),
          expected: fixed({
            actor: a.people.owner,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: a.privateChannelId,
            channelId: a.privateChannelId,
            before: { userId: target.id },
          }),
        };
      },
    },
    {
      action: 'channelMember.leave',
      async prepare(a) {
        const who = a.people.member;
        await call(a.people.owner, 'PUT', `/api/channels/${a.privateChannelId}/members/${who.id}`);
        return {
          act: () => call(who, 'DELETE', `/api/channels/${a.privateChannelId}/members/me`),
          expected: fixed({
            actor: who,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: a.privateChannelId,
            channelId: a.privateChannelId,
          }),
        };
      },
    },
    {
      action: 'privateChannel.join',
      async prepare(a) {
        const other = idOf(
          await call(a.people.admin, 'POST', `${base(a)}/channels`, {
            name: 'hidden',
            visibility: 'private',
          }),
        );
        return {
          act: () => call(a.people.owner, 'POST', `${base(a)}/private-channels/${other}/join`),
          expected: fixed({
            actor: a.people.owner,
            serverId: a.serverId,
            targetType: 'channel',
            targetId: other,
            channelId: other,
            after: { userId: a.people.owner.id },
          }),
        };
      },
    },
    {
      action: 'app.user.disable',
      async prepare(a) {
        const admin = await appAdmin();
        const target = a.people.member;
        return {
          act: () => call(admin, 'POST', `/api/admin/users/${target.id}/disable`),
          expected: fixed({
            actor: admin,
            serverId: null,
            targetType: 'user',
            targetId: target.id,
            before: { status: 'active' },
            after: { status: 'disabled' },
          }),
        };
      },
    },
    {
      action: 'app.user.enable',
      async prepare(a) {
        const admin = await appAdmin();
        const target = a.people.member;
        await call(admin, 'POST', `/api/admin/users/${target.id}/disable`);
        return {
          act: () => call(admin, 'POST', `/api/admin/users/${target.id}/enable`),
          expected: fixed({
            actor: admin,
            serverId: null,
            targetType: 'user',
            targetId: target.id,
            before: { status: 'disabled' },
            after: { status: 'active' },
          }),
        };
      },
    },
    {
      action: 'app.server.disable',
      async prepare(a) {
        const admin = await appAdmin();
        return {
          act: () => call(admin, 'POST', `/api/admin/servers/${a.serverId}/disable`),
          expected: fixed({
            actor: admin,
            serverId: null,
            targetType: 'server',
            targetId: a.serverId,
            before: { status: 'active' },
            after: { status: 'disabled' },
          }),
        };
      },
    },
    {
      action: 'app.server.enable',
      async prepare(a) {
        const admin = await appAdmin();
        await call(admin, 'POST', `/api/admin/servers/${a.serverId}/disable`);
        return {
          act: () => call(admin, 'POST', `/api/admin/servers/${a.serverId}/enable`),
          expected: fixed({
            actor: admin,
            serverId: null,
            targetType: 'server',
            targetId: a.serverId,
            before: { status: 'disabled' },
            after: { status: 'active' },
          }),
        };
      },
    },
    {
      action: 'app.server.delete',
      async prepare(a) {
        const admin = await appAdmin();
        return {
          act: () => call(admin, 'DELETE', `/api/admin/servers/${a.serverId}`),
          expected: fixed({
            actor: admin,
            serverId: null,
            targetType: 'server',
            targetId: a.serverId,
          }),
        };
      },
    },
    {
      action: 'app.settings.update',
      async prepare() {
        const admin = await appAdmin();
        return {
          act: () => call(admin, 'PATCH', '/api/admin/settings', { serverCreation: 'app_admins' }),
          expected: fixed({
            actor: admin,
            serverId: null,
            targetType: 'setting',
            targetId: null,
            before: { serverCreation: 'everyone' },
            after: { serverCreation: 'app_admins' },
          }),
        };
      },
    },
  ];

  it.each(scenarios.map((scenario) => [scenario.action, scenario] as const))(
    '%s',
    async (action, scenario) => {
      const a = await fixture.serverWithRoles('alpha');
      const { act, expected } = await scenario.prepare(a, fixture);
      const seen = new Set((await database.db.select().from(auditEntry)).map((row) => row.id));

      const reply = await act();

      expect(reply.status, 'the action itself succeeds').toBeLessThan(300);
      const written = (await database.db.select().from(auditEntry)).filter(
        (row) => !seen.has(row.id),
      );
      const want = expected(reply);
      expect(written.map((row) => row.action)).toEqual([action]);
      expect(written[0]).toMatchObject({
        actorId: want.actor.id,
        serverId: want.serverId,
        targetType: want.targetType,
        targetId: want.membershipOf
          ? await membershipId(want.serverId, want.membershipOf)
          : want.targetId,
        ...(want.channelId && { channelId: want.channelId }),
        ...(want.before !== undefined && { before: want.before }),
        ...(want.after !== undefined && { after: want.after }),
      });
    },
  );

  it('covers every audited action named in docs/workflows.md', () => {
    const covered = scenarios.map((scenario) => scenario.action);
    expect(covered).toEqual(
      expect.arrayContaining([
        'server.create',
        'member.join',
        'invite.accept',
        'member.updateRole',
        'member.leave',
        'member.remove',
        'member.ban',
        'member.unban',
        'server.update',
        'server.delete',
        'channel.create',
        'channel.update',
        'channel.reorder',
        'channel.delete',
        'app.user.enable',
        'app.server.disable',
        'app.server.enable',
        'app.server.delete',
        'app.settings.update',
      ]),
    );
  });
});
