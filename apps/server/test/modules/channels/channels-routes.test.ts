import { silentBus } from '../../support/silent-bus';
import { createReadStateReader } from '../../../src/modules/messaging';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { channel, channelMember, createChannels } from '../../../src/modules/channels';
import { createTransactionRunner } from '../../../src/modules/channels/adapters/transaction';
import { loadChannelScope } from '../../../src/modules/channels/domain/scope';
import { appUser, createIdentity } from '../../../src/modules/identity';
import type { OidcClient } from '../../../src/modules/identity/domain/ports';
import { createServers } from '../../../src/modules/servers';
import { membership } from '../../../src/modules/servers/adapters/schema';
import { closeTestApps, PUBLIC_ORIGIN, testApp } from '../../support/app';
import { useTestDatabase } from '../../support/db';

const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const WRITE_LIMIT = 20;
const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};

interface ChannelBody {
  id: string;
  name: string;
}
interface ListBody {
  items: (ChannelBody & Record<string, unknown>)[];
}

describe('channels', () => {
  const database = useTestDatabase();
  let app: FastifyInstance;
  let signIn: (name: string) => Promise<string>;

  beforeEach(async () => {
    const identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: [] },
      oidc: unusedOidc,
    });
    const options = { requireSession: identity.requireSession, sessionOf: identity.sessionOf };
    const channels = createChannels(database.db, {
      bus: silentBus,
      ...options,
      channelWriteRateLimitPerMinute: WRITE_LIMIT,
      readState: createReadStateReader(database.db),
      now: () => new Date('2026-03-01T12:00:00Z'),
    });
    const servers = createServers(database.db, {
      bus: silentBus,
      ...options,
      creationPolicy: { current: () => Promise.resolve('everyone') },
      membershipEndedHook: channels.membershipEndedHook,
      inviteAcceptRateLimitPerMinute: 10,
    });
    app = await testApp({
      routes: (instance) => {
        servers.registerRoutes(instance);
        channels.registerRoutes(instance);
      },
    });
    signIn = async (name) => {
      const result = await identity.signInUser({
        issuer: ISSUER,
        subject: name,
        claims: { name },
        requestId: 'test',
        sourceAddress: '127.0.0.1',
      });
      if (!result.ok) throw new Error('sign-in failed');
      return result.token;
    };
  });
  afterEach(closeTestApps);

  async function call(token: string, method: string, url: string, payload?: object) {
    const response = await app.inject({
      method: method as 'GET',
      url,
      headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
      ...(payload && { payload }),
    });
    return {
      status: response.statusCode,
      body: (response.body ? JSON.parse(response.body) : null) as unknown,
      raw: response.body,
    };
  }
  const userId = async (name: string): Promise<string> => {
    const [user] = await database.db.select().from(appUser).where(eq(appUser.displayName, name));
    return user?.id ?? '';
  };
  const codeOf = (body: unknown): string => (body as { error: { code: string } }).error.code;

  /** A public server owned by ada; the named users join as members. */
  async function serverWith(...members: string[]) {
    const ada = await signIn('ada');
    const created = await call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' });
    const serverId = (created.body as { id: string }).id;
    for (const name of members) {
      await call(await signIn(name), 'POST', `/api/servers/${serverId}/join`);
    }
    return { serverId, ada, channelsUrl: `/api/servers/${serverId}/channels` };
  }
  const makeChannel = async (token: string, url: string, body: object): Promise<ChannelBody> =>
    (await call(token, 'POST', url, body)).body as ChannelBody;
  const namesOf = async (token: string, url: string): Promise<string[]> =>
    ((await call(token, 'GET', url)).body as ListBody).items.map((item) => item.name);

  it('lists public channels and only the private ones the caller is in, in order, without a position', async () => {
    const { ada, channelsUrl, serverId } = await serverWith('bo');
    const bo = await signIn('bo');
    await makeChannel(ada, channelsUrl, { name: 'one' });
    await makeChannel(ada, channelsUrl, { name: 'secret', visibility: 'private' });
    await makeChannel(ada, channelsUrl, { name: 'two' });

    const adaList = await call(ada, 'GET', channelsUrl);
    const boList = await call(bo, 'GET', channelsUrl);

    expect((adaList.body as ListBody).items.map((item) => item.name)).toEqual([
      'one',
      'secret',
      'two',
    ]);
    expect((boList.body as ListBody).items.map((item) => item.name)).toEqual(['one', 'two']);
    const [first] = (boList.body as ListBody).items;
    expect(first).toMatchObject({ lastSeq: 0, lastReadSeq: 0, unreadCount: 0 });
    expect(first).not.toHaveProperty('position');
    expect((await call(bo, 'GET', `/api/servers/${serverId}/channels`)).status).toBe(200);
  });

  it('makes the creator of a private channel its first ChannelMember, and refuses a moderator', async () => {
    const { ada, channelsUrl, serverId } = await serverWith('mo');
    const mo = await signIn('mo');
    await database.db
      .update(membership)
      .set({ role: 'moderator' })
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, await userId('mo'))));

    const created = await call(ada, 'POST', channelsUrl, { name: 'vault', visibility: 'private' });
    const refused = await call(mo, 'POST', channelsUrl, { name: 'nope' });

    expect(created.status).toBe(201);
    const members = await database.db.select().from(channelMember);
    expect(members.map((row) => row.userId)).toEqual([await userId('ada')]);
    expect(refused.status).toBe(403);
    expect(codeOf(refused.body)).toBe('FORBIDDEN');
  });

  it('refuses "General" after "general" with CONFLICT and no id, and frees the name once deleted', async () => {
    const { ada, channelsUrl } = await serverWith();
    const first = await makeChannel(ada, channelsUrl, { name: 'general' });

    const clash = await call(ada, 'POST', channelsUrl, { name: 'General', visibility: 'private' });
    await call(ada, 'DELETE', `/api/channels/${first.id}`);
    const reused = await call(ada, 'POST', channelsUrl, { name: 'General' });

    expect(clash.status).toBe(409);
    expect(codeOf(clash.body)).toBe('CONFLICT');
    expect(clash.raw).not.toContain(first.id);
    expect(reused.status).toBe(201);
  });

  it('renames, sets a topic, refuses a taken name, and allows changing only the case of its own name', async () => {
    const { ada, channelsUrl } = await serverWith();
    const one = await makeChannel(ada, channelsUrl, { name: 'one' });
    await makeChannel(ada, channelsUrl, { name: 'two' });

    const topic = await call(ada, 'PATCH', `/api/channels/${one.id}`, { topic: 'plans' });
    const clash = await call(ada, 'PATCH', `/api/channels/${one.id}`, { name: 'TWO' });
    const recased = await call(ada, 'PATCH', `/api/channels/${one.id}`, { name: 'ONE' });

    expect(topic.body).toMatchObject({ name: 'one', topic: 'plans' });
    expect(clash.status).toBe(409);
    expect(recased.body).toMatchObject({ name: 'ONE', topic: 'plans' });
  });

  it('refuses the 501st live channel with CONFLICT', async () => {
    const { ada, channelsUrl, serverId } = await serverWith();
    const rows = Array.from({ length: 500 }, (_, index) => ({
      serverId,
      name: `bulk-${String(index)}`,
      position: index,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    await database.db.insert(channel).values(rows);

    const refused = await call(ada, 'POST', channelsUrl, { name: 'one too many' });

    expect(refused.status).toBe(409);
  });

  it('reorders the visible channels within their positions and leaves hidden ones in place', async () => {
    const { ada, channelsUrl } = await serverWith('bo');
    const bo = await signIn('bo');
    const one = await makeChannel(ada, channelsUrl, { name: 'one' });
    await makeChannel(ada, channelsUrl, { name: 'hidden', visibility: 'private' });
    const two = await makeChannel(ada, channelsUrl, { name: 'two' });
    await call(ada, 'PATCH', `/api/channels/${two.id}`, { topic: 'x' });
    const orderUrl = channelsUrl.replace('channels', 'channel-order');

    const omittingOwnHidden = await call(ada, 'PUT', orderUrl, { channelIds: [two.id, one.id] });
    const incomplete = await call(ada, 'PUT', orderUrl, { channelIds: [one.id] });
    const refusedForMember = await call(bo, 'PUT', orderUrl, { channelIds: [two.id, one.id] });

    expect(omittingOwnHidden.status).toBe(409);
    expect(incomplete.status).toBe(409);
    expect(refusedForMember.status).toBe(403);
    const adaIds = ((await call(ada, 'GET', channelsUrl)).body as ListBody).items.map((i) => i.id);
    const full = await call(ada, 'PUT', orderUrl, {
      channelIds: [two.id, adaIds[1] ?? '', one.id],
    });
    expect((full.body as ListBody).items.map((item) => item.name)).toEqual([
      'two',
      'hidden',
      'one',
    ]);
    expect(await namesOf(bo, channelsUrl)).toEqual(['two', 'one']);
    const positions = await database.db.select().from(channel).orderBy(channel.position);
    expect(positions.map((row) => [row.name, row.position])).toEqual([
      ['two', 0],
      ['hidden', 1],
      ['one', 2],
    ]);
  });

  it('answers the same NOT_FOUND for a random id, a deleted channel, a foreign channel and a hidden private channel', async () => {
    const { ada, channelsUrl } = await serverWith('bo');
    const bo = await signIn('bo');
    const deleted = await makeChannel(ada, channelsUrl, { name: 'gone' });
    await call(ada, 'DELETE', `/api/channels/${deleted.id}`);
    const hidden = await makeChannel(ada, channelsUrl, { name: 'hidden', visibility: 'private' });
    const other = await call(await signIn('cy'), 'POST', '/api/servers', {
      name: 'Other',
      visibility: 'public',
    });
    const foreign = await makeChannel(
      await signIn('cy'),
      `/api/servers/${(other.body as { id: string }).id}/channels`,
      { name: 'theirs' },
    );
    const ids = [crypto.randomUUID(), deleted.id, foreign.id, hidden.id];

    const answers = await Promise.all(
      ids.map((id) => call(bo, 'PATCH', `/api/channels/${id}`, { topic: 'x' })),
    );

    for (const answer of answers) expect(answer.status).toBe(404);
    expect(
      new Set(answers.map((answer) => answer.raw.replace(/"requestId":"[^"]*"/, ''))).size,
    ).toBe(1);

    const run = createTransactionRunner(database.db, silentBus);
    const scopes = await Promise.all(
      ids.map((id) =>
        run((tx) => loadChannelScope(tx, id, '00000000-0000-7000-8000-000000000000')),
      ),
    );
    for (const scope of scopes) expect(scope.facts.membership).toBeUndefined();
  });

  it('removes only that user private-channel grants in that server when the membership ends', async () => {
    const { ada, channelsUrl, serverId } = await serverWith('bo');
    const bo = await signIn('bo');
    const vault = await makeChannel(ada, channelsUrl, { name: 'vault', visibility: 'private' });
    const other = await call(ada, 'POST', '/api/servers', { name: 'Two', visibility: 'public' });
    const otherId = (other.body as { id: string }).id;
    const elsewhere = await makeChannel(ada, `/api/servers/${otherId}/channels`, {
      name: 'secret',
      visibility: 'private',
    });
    const boId = await userId('bo');
    const adaId = await userId('ada');
    await database.db.insert(channelMember).values([
      { serverId, channelId: vault.id, userId: boId, addedBy: adaId, addedAt: new Date() },
      {
        serverId: otherId,
        channelId: elsewhere.id,
        userId: boId,
        addedBy: adaId,
        addedAt: new Date(),
      },
    ]);

    await call(bo, 'DELETE', `/api/servers/${serverId}/members/me`);

    const rows = await database.db.select().from(channelMember);
    const pairs = rows
      .map((row) => `${row.channelId}:${row.userId}`)
      .sort((a, b) => a.localeCompare(b));
    expect(pairs).toEqual(
      [`${vault.id}:${adaId}`, `${elsewhere.id}:${adaId}`, `${elsewhere.id}:${boId}`].sort((a, b) =>
        a.localeCompare(b),
      ),
    );
  });

  it('writes audit entries that hold no name or topic for a private channel', async () => {
    const { ada, channelsUrl, serverId } = await serverWith();
    const orderUrl = `/api/servers/${serverId}/channel-order`;
    const vault = await makeChannel(ada, channelsUrl, { name: 'vault', visibility: 'private' });
    const open = await makeChannel(ada, channelsUrl, { name: 'open' });
    await call(ada, 'PATCH', `/api/channels/${vault.id}`, { name: 'renamed-vault', topic: 'hush' });
    await call(ada, 'PUT', orderUrl, { channelIds: [open.id, vault.id] });
    await call(ada, 'DELETE', `/api/channels/${vault.id}`);

    const entries = await database.db
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.serverId, serverId));

    const channelEntries = entries.filter((entry) => entry.action.startsWith('channel.'));
    expect(channelEntries.map((entry) => entry.action).sort((a, b) => a.localeCompare(b))).toEqual([
      'channel.create',
      'channel.create',
      'channel.delete',
      'channel.reorder',
      'channel.update',
    ]);
    const text = JSON.stringify(
      channelEntries.filter(
        (entry) => entry.targetId === vault.id || entry.action === 'channel.reorder',
      ),
    );
    for (const secret of ['vault', 'renamed-vault', 'hush', vault.id + '"]']) {
      expect(text).not.toContain(secret);
    }
  });

  it('answers RATE_LIMITED to the 21st create or rename within a minute', async () => {
    const { ada, channelsUrl } = await serverWith();
    const first = await makeChannel(ada, channelsUrl, { name: 'c0' });
    for (let index = 1; index < WRITE_LIMIT - 1; index += 1) {
      await call(ada, 'POST', channelsUrl, { name: `c${String(index)}` });
    }
    const twentieth = await call(ada, 'PATCH', `/api/channels/${first.id}`, { name: 'renamed' });

    const twentyFirst = await call(ada, 'POST', channelsUrl, { name: 'one more' });

    expect(twentieth.status).toBe(200);
    expect(twentyFirst.status).toBe(429);
    expect(codeOf(twentyFirst.body)).toBe('RATE_LIMITED');
  });
});
