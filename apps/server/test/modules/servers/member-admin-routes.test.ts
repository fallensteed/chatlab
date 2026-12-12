import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { appUser, createIdentity } from '../../../src/modules/identity';
import type { OidcClient } from '../../../src/modules/identity/domain/ports';
import type { Notification, RealtimeBus } from '../../../src/modules/realtime';
import type { Queryable } from '../../../src/db/client';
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

describe('member administration routes', () => {
  const database = useTestDatabase();
  const published: Notification[] = [];
  let app: FastifyInstance;
  let signIn: (name: string) => Promise<string>;

  beforeEach(async () => {
    published.length = 0;
    const bus: RealtimeBus<Queryable> = {
      publish: (_tx, notification) => {
        published.push(notification);
        return Promise.resolve();
      },
      subscribe: () => Promise.resolve(() => Promise.resolve()),
    };
    const identity = createIdentity(database.db, {
      bus,
      appAdmin: { subjects: [] },
      oidc: unusedOidc,
    });
    const servers = createServers(database.db, {
      bus,
      creationPolicy: { current: () => Promise.resolve('everyone') },
      membershipEndedHook: { membershipEnded: () => Promise.resolve() },
      inviteAcceptRateLimitPerMinute: 10,
      requireSession: identity.requireSession,
      sessionOf: identity.sessionOf,
    });
    app = await testApp({
      routes: (instance) => {
        servers.registerRoutes(instance);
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

  async function call(
    token: string,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) {
    const response = await app.inject({
      method,
      url,
      headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
      ...(payload && { payload }),
    });
    return {
      status: response.statusCode,
      body: response.body ? (JSON.parse(response.body) as Record<string, unknown>) : null,
    };
  }

  const userId = async (displayName: string): Promise<string> => {
    const [user] = await database.db
      .select()
      .from(appUser)
      .where(eq(appUser.displayName, displayName));
    return user?.id ?? '';
  };
  const stateOf = async (serverId: string, user: string) => {
    const [row] = await database.db
      .select()
      .from(membership)
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, await userId(user))));
    return row?.state;
  };

  /** A server owned by ada with the named people joined as plain members. */
  async function serverWith(...names: string[]) {
    const ada = await signIn('ada');
    const created = await call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' });
    const serverId = String(created.body?.id);
    const tokens: Record<string, string> = { ada };
    for (const name of names) {
      tokens[name] = await signIn(name);
      await call(tokens[name], 'POST', `/api/servers/${serverId}/join`);
    }
    return { serverId, tokens };
  }
  const roleUrl = async (serverId: string, user: string) =>
    `/api/servers/${serverId}/members/${await userId(user)}`;

  it('lets an owner promote a member, records before and after, and announces it', async () => {
    const { serverId, tokens } = await serverWith('bo');

    const result = await call(tokens.ada ?? '', 'PATCH', await roleUrl(serverId, 'bo'), {
      role: 'admin',
    });

    const [entry] = await database.db
      .select()
      .from(auditEntry)
      .where(and(eq(auditEntry.serverId, serverId), eq(auditEntry.action, 'member.updateRole')));
    expect(result).toMatchObject({ status: 200, body: { displayName: 'bo', role: 'admin' } });
    expect([entry?.before, entry?.after]).toEqual([{ role: 'member' }, { role: 'admin' }]);
    expect(published).toContainEqual({
      scope: 'server',
      type: 'memberRoleChanged',
      serverId,
      userId: await userId('bo'),
    });
  });

  it.each([
    ['changes their own role', 'ada', 'ada', 'member'],
    ['grants admin as an admin', 'bo', 'cy', 'admin'],
    ['grants owner as an admin', 'bo', 'cy', 'owner'],
    ['changes an owner as an admin', 'bo', 'ada', 'member'],
  ])('refuses when someone %s', async (_name, actor, target, role) => {
    const { serverId, tokens } = await serverWith('bo', 'cy');
    await call(tokens.ada ?? '', 'PATCH', await roleUrl(serverId, 'bo'), { role: 'admin' });

    const result = await call(tokens[actor] ?? '', 'PATCH', await roleUrl(serverId, target), {
      role,
    });

    expect(result).toMatchObject({ status: 403, body: { error: { code: 'FORBIDDEN' } } });
  });

  it('answers NOT_FOUND for the role of someone who is not a member', async () => {
    const { serverId, tokens } = await serverWith();
    const stranger = await signIn('zed');

    const result = await call(tokens.ada ?? '', 'PATCH', await roleUrl(serverId, 'zed'), {
      role: 'admin',
    });

    expect(stranger).toBeTruthy();
    expect(result).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
  });

  it('ends a membership by remove and by ban', async () => {
    const { serverId, tokens } = await serverWith('bo', 'cy');

    const removed = await call(tokens.ada ?? '', 'DELETE', await roleUrl(serverId, 'bo'));
    const banned = await call(
      tokens.ada ?? '',
      'PUT',
      `/api/servers/${serverId}/bans/${await userId('cy')}`,
      { reason: 'spam' },
    );

    expect([removed.status, banned.status]).toEqual([204, 204]);
    expect([await stateOf(serverId, 'bo'), await stateOf(serverId, 'cy')]).toEqual([
      'removed',
      'banned',
    ]);
  });

  it('lets an unbanned user rejoin and refuses to unban an active member', async () => {
    const { serverId, tokens } = await serverWith('bo', 'cy');
    const banUrl = `/api/servers/${serverId}/bans/${await userId('bo')}`;
    await call(tokens.ada ?? '', 'PUT', banUrl);

    const rejoinWhileBanned = await call(tokens.bo ?? '', 'POST', `/api/servers/${serverId}/join`);
    const unbanned = await call(tokens.ada ?? '', 'DELETE', banUrl);
    const rejoined = await call(tokens.bo ?? '', 'POST', `/api/servers/${serverId}/join`);
    const unbanActive = await call(
      tokens.ada ?? '',
      'DELETE',
      `/api/servers/${serverId}/bans/${await userId('cy')}`,
    );

    expect(rejoinWhileBanned.body).toMatchObject({ error: { code: 'BANNED' } });
    expect([unbanned.status, rejoined.status]).toEqual([204, 200]);
    expect(unbanActive).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
  });

  it('lists bans newest first in pages', async () => {
    const { serverId, tokens } = await serverWith('bo', 'cy', 'di');
    for (const name of ['bo', 'cy', 'di']) {
      await call(tokens.ada ?? '', 'PUT', `/api/servers/${serverId}/bans/${await userId(name)}`, {
        reason: `by ${name}`,
      });
    }

    const first = await call(tokens.ada ?? '', 'GET', `/api/servers/${serverId}/bans?limit=2`);
    const cursor = encodeURIComponent(String(first.body?.nextCursor));
    const second = await call(
      tokens.ada ?? '',
      'GET',
      `/api/servers/${serverId}/bans?limit=2&cursor=${cursor}`,
    );

    const names = [first, second].flatMap(({ body }) =>
      (body?.items as { displayName: string }[]).map((item) => item.displayName),
    );
    expect(names).toEqual(['di', 'cy', 'bo']);
    expect(second.body).toMatchObject({ nextCursor: null });
    expect(first.body?.items).toMatchObject([{ reason: 'by di' }, { reason: 'by cy' }]);
  });

  it('refuses a malformed ban cursor and a member listing bans', async () => {
    const { serverId, tokens } = await serverWith('bo');
    const base = `/api/servers/${serverId}/bans`;
    const badDate = Buffer.from(JSON.stringify(['nope', 'x'])).toString('base64url');

    const results = [
      await call(tokens.ada ?? '', 'GET', `${base}?cursor=${badDate}`),
      await call(tokens.bo ?? '', 'GET', base),
    ];

    expect(results.map(({ status }) => status)).toEqual([400, 403]);
  });
});
