import { silentBus } from '../../support/silent-bus';
import { createReadStateReader } from '../../../src/modules/messaging';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { channelMember, createChannels } from '../../../src/modules/channels';
import { appUser, createIdentity } from '../../../src/modules/identity';
import type { OidcClient } from '../../../src/modules/identity/domain/ports';
import { createServers } from '../../../src/modules/servers';
import { membership } from '../../../src/modules/servers/adapters/schema';
import { closeTestApps, PUBLIC_ORIGIN, testApp } from '../../support/app';
import { useTestDatabase } from '../../support/db';

const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};

const byText = (a: unknown, b: unknown): number => String(a).localeCompare(String(b));

interface Listed {
  items: Record<string, unknown>[];
  nextCursor: string | null;
}

describe('channel members and private channel oversight', () => {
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
      channelWriteRateLimitPerMinute: 50,
      readState: createReadStateReader(database.db),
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
      body: (response.body ? JSON.parse(response.body) : null) as Record<string, unknown> | null,
    };
  }
  const userId = async (name: string): Promise<string> => {
    const [user] = await database.db.select().from(appUser).where(eq(appUser.displayName, name));
    return user?.id ?? '';
  };
  const setRole = async (serverId: string, name: string, role: string) => {
    await database.db
      .update(membership)
      .set({ role })
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, await userId(name))));
  };
  const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);

  /** A public server owned by ada with a private channel "vault" ada is in, and a public one. */
  async function setup(...members: string[]) {
    const ada = await signIn('ada');
    const created = await call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' });
    const serverId = idOf(created.body);
    for (const name of members) {
      await call(await signIn(name), 'POST', `/api/servers/${serverId}/join`);
    }
    const url = `/api/servers/${serverId}/channels`;
    const vault = idOf(
      (await call(ada, 'POST', url, { name: 'vault', visibility: 'private' })).body,
    );
    const lobby = idOf((await call(ada, 'POST', url, { name: 'lobby' })).body);
    return { ada, serverId, vault, lobby, members: `/api/channels/${vault}/members` };
  }

  it('lets a ChannelMember add an active server member, and adding twice keeps one row and one audit entry', async () => {
    const { ada, vault, members } = await setup('bo');
    const bo = await userId('bo');

    const first = await call(ada, 'PUT', `${members}/${bo}`);
    const second = await call(ada, 'PUT', `${members}/${bo}`);

    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body).toEqual(first.body);
    expect(first.body).toMatchObject({ userId: bo, displayName: 'bo' });
    const rows = await database.db
      .select()
      .from(channelMember)
      .where(eq(channelMember.channelId, vault));
    expect(rows).toHaveLength(2);
    const audits = await database.db
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, 'channelMember.add'));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).toContain(vault);
  });

  it('answers NOT_FOUND when adding a user who left the server or never joined', async () => {
    const { ada, members } = await setup('bo');
    const bo = await userId('bo');
    await signIn('cy');
    const outsider = await userId('cy');
    await database.db.update(membership).set({ state: 'left' }).where(eq(membership.userId, bo));

    const left = await call(ada, 'PUT', `${members}/${bo}`);
    const stranger = await call(ada, 'PUT', `${members}/${outsider}`);

    expect(left.status).toBe(404);
    expect(stranger.status).toBe(404);
  });

  it('lets a moderator remove a ChannelMember but not an admin, and nobody removes themself through remove', async () => {
    const { ada, serverId, members } = await setup('mo', 'ad', 'bo');
    await setRole(serverId, 'mo', 'moderator');
    await setRole(serverId, 'ad', 'admin');
    const mo = await signIn('mo');
    for (const name of ['mo', 'ad', 'bo'])
      await call(ada, 'PUT', `${members}/${await userId(name)}`);

    const ownAttempt = await call(mo, 'DELETE', `${members}/${await userId('mo')}`);
    const adminAttempt = await call(mo, 'DELETE', `${members}/${await userId('ad')}`);
    const removed = await call(mo, 'DELETE', `${members}/${await userId('bo')}`);
    const again = await call(mo, 'DELETE', `${members}/${await userId('bo')}`);

    expect(ownAttempt.status).toBe(403);
    expect(adminAttempt.status).toBe(403);
    expect(removed.status).toBe(204);
    expect(again.status).toBe(404);
  });

  it('refuses a plain member who is a ChannelMember from removing anyone', async () => {
    const { ada, members } = await setup('bo', 'cy');
    for (const name of ['bo', 'cy']) await call(ada, 'PUT', `${members}/${await userId(name)}`);

    const refused = await call(await signIn('bo'), 'DELETE', `${members}/${await userId('cy')}`);

    expect(refused.status).toBe(403);
  });

  it('lists ChannelMembers by user id in pages, and hides the channel from non-members', async () => {
    const { ada, members } = await setup('bo', 'cy');
    await call(ada, 'PUT', `${members}/${await userId('bo')}`);

    const page = await call(ada, 'GET', `${members}?limit=1`);
    const next = await call(
      ada,
      'GET',
      `${members}?limit=1&cursor=${String(page.body?.['nextCursor'])}`,
    );
    const hidden = await call(await signIn('cy'), 'GET', members);
    const ids = [
      ...(page.body as unknown as Listed).items,
      ...(next.body as unknown as Listed).items,
    ]
      .map((item) => item['userId'])
      .sort(byText);

    expect(ids).toEqual([await userId('ada'), await userId('bo')].sort(byText));
    expect((next.body as unknown as Listed).nextCursor).toBeNull();
    expect(hidden.status).toBe(404);
  });

  it('answers FORBIDDEN on every channel member route of a public channel', async () => {
    const { ada, lobby } = await setup('bo');
    const bo = await userId('bo');
    const base = `/api/channels/${lobby}/members`;

    const statuses = [
      (await call(ada, 'GET', base)).status,
      (await call(ada, 'PUT', `${base}/${bo}`)).status,
      (await call(ada, 'DELETE', `${base}/${bo}`)).status,
      (await call(ada, 'DELETE', `${base}/me`)).status,
    ];

    expect(statuses).toEqual([403, 403, 403, 403]);
  });

  it('lets the last member leave, after which the owner still lists and joins the channel', async () => {
    const { ada, serverId, vault, members } = await setup();
    const listUrl = `/api/servers/${serverId}/private-channels`;

    const left = await call(ada, 'DELETE', `${members}/me`);
    const gone = await call(ada, 'GET', members);
    const listed = await call(ada, 'GET', listUrl);
    const joined = await call(ada, 'POST', `${listUrl}/${vault}/join`);
    const joinedAgain = await call(ada, 'POST', `${listUrl}/${vault}/join`);

    expect(left.status).toBe(204);
    expect(gone.status).toBe(404);
    expect(listed.body).toEqual({
      items: [{ id: vault, name: 'vault', memberCount: 0 }],
      nextCursor: null,
    });
    expect([joined.status, joinedAgain.status]).toEqual([201, 200]);
    expect(joined.body).toMatchObject({ id: vault, name: 'vault', visibility: 'private' });
    const actions = (await database.db.select().from(auditEntry)).map((row) => row.action);
    expect(actions.filter((action) => action === 'privateChannel.join')).toHaveLength(1);
    expect(actions).toContain('channelMember.leave');
  });

  it('shows the owner counts without names, and refuses an admin the list and join', async () => {
    const { ada, serverId, vault } = await setup('ad');
    await setRole(serverId, 'ad', 'admin');
    const ad = await signIn('ad');
    const listUrl = `/api/servers/${serverId}/private-channels`;

    const owner = await call(ada, 'GET', listUrl);
    const listRefused = await call(ad, 'GET', listUrl);
    const joinRefused = await call(ad, 'POST', `${listUrl}/${vault}/join`);

    expect(owner.body).toEqual({
      items: [{ id: vault, name: 'vault', memberCount: 1 }],
      nextCursor: null,
    });
    expect([listRefused.status, joinRefused.status]).toEqual([403, 403]);
  });

  it('pages private channels by name and answers NOT_FOUND for public, missing or foreign channels', async () => {
    const { ada, serverId, lobby } = await setup();
    await call(ada, 'POST', `/api/servers/${serverId}/channels`, {
      name: 'attic',
      visibility: 'private',
    });
    const other = await call(ada, 'POST', '/api/servers', { name: 'Other', visibility: 'public' });
    const foreign = idOf(
      (
        await call(ada, 'POST', `/api/servers/${idOf(other.body)}/channels`, {
          name: 'x',
          visibility: 'private',
        })
      ).body,
    );
    const listUrl = `/api/servers/${serverId}/private-channels`;

    const first = await call(ada, 'GET', `${listUrl}?limit=1`);
    const second = await call(
      ada,
      'GET',
      `${listUrl}?limit=1&cursor=${String(first.body?.['nextCursor'])}`,
    );
    const refused = await Promise.all(
      [lobby, foreign, '0190a000-0000-7000-8000-000000000000'].map((id) =>
        call(ada, 'POST', `${listUrl}/${id}/join`),
      ),
    );

    expect((first.body as unknown as Listed).items.map((item) => item['name'])).toEqual(['attic']);
    expect((second.body as unknown as Listed).items.map((item) => item['name'])).toEqual(['vault']);
    expect(refused.map((response) => response.status)).toEqual([404, 404, 404]);
  });
});
