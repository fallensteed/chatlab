import { silentBus } from '../../support/silent-bus';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { appUser, createIdentity } from '../../../src/modules/identity';
import type { OidcClient } from '../../../src/modules/identity/domain/ports';
import { createServers } from '../../../src/modules/servers';
import { membership, server } from '../../../src/modules/servers/adapters/schema';
import { closeTestApps, PUBLIC_ORIGIN, testApp } from '../../support/app';
import { useTestDatabase } from '../../support/db';

const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const UNKNOWN_ID = '018f0000-0000-7000-8000-000000000000';

const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};

describe('servers routes', () => {
  const database = useTestDatabase();
  let app: FastifyInstance;
  let signIn: (name: string) => Promise<string>;

  beforeEach(async () => {
    const identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: [] },
      oidc: unusedOidc,
    });
    const servers = createServers(database.db, {
      bus: silentBus,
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
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
  ) {
    const response = await app.inject({
      method,
      url,
      headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
      ...(payload && { payload }),
    });
    const text = response.body;
    return { status: response.statusCode, body: text ? (JSON.parse(text) as unknown) : null };
  }

  const create = async (token: string, name: string, visibility = 'public') => {
    const { body } = await call(token, 'POST', '/api/servers', { name, visibility });
    return (body as { id: string }).id;
  };
  const auditActions = async (serverId: string) =>
    (await database.db.select().from(auditEntry).where(eq(auditEntry.serverId, serverId)))
      .map((entry) => entry.action)
      .sort((a, b) => a.localeCompare(b));
  const userId = async (displayName: string): Promise<string> => {
    const [user] = await database.db
      .select()
      .from(appUser)
      .where(eq(appUser.displayName, displayName));
    return user?.id ?? '';
  };

  it('makes the creator the owner and lists the server for them', async () => {
    const ada = await signIn('ada');
    const created = await call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' });
    const listed = await call(ada, 'GET', '/api/servers');

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Lab', visibility: 'public', myRole: 'owner' });
    expect(listed.body).toMatchObject({
      items: [{ name: 'Lab', myRole: 'owner' }],
      nextCursor: null,
    });
  });

  it('refuses unauthenticated callers and malformed bodies', async () => {
    const ada = await signIn('ada');
    const anonymous = await call('nope', 'GET', '/api/servers');
    const invalid = await call(ada, 'POST', '/api/servers', { name: '', visibility: 'public' });
    const badCursor = await call(ada, 'GET', '/api/servers?cursor=%21%21');

    expect([anonymous.status, invalid.status, badCursor.status]).toEqual([401, 400, 400]);
  });

  describe('join', () => {
    it('makes a member, and joining twice returns the same membership without a second audit entry', async () => {
      const ada = await signIn('ada');
      const bo = await signIn('bo');
      const serverId = await create(ada, 'Lab');

      const first = await call(bo, 'POST', `/api/servers/${serverId}/join`);
      const second = await call(bo, 'POST', `/api/servers/${serverId}/join`);

      expect(first.body).toMatchObject({ displayName: 'bo', role: 'member' });
      expect(second.body).toEqual(first.body);
      expect(await auditActions(serverId)).toEqual(['member.join', 'server.create']);
    });

    it('answers BANNED for a banned user and NOT_FOUND for invite-only or missing servers', async () => {
      const ada = await signIn('ada');
      const bo = await signIn('bo');
      const publicId = await create(ada, 'Open');
      const privateId = await create(ada, 'Closed', 'invite_only');
      await call(bo, 'POST', `/api/servers/${publicId}/join`);
      await database.db
        .update(membership)
        .set({ state: 'banned', banReason: 'spam' })
        .where(eq(membership.serverId, publicId));

      const banned = await call(bo, 'POST', `/api/servers/${publicId}/join`);
      const hidden = await call(bo, 'POST', `/api/servers/${privateId}/join`);
      const missing = await call(bo, 'POST', `/api/servers/${UNKNOWN_ID}/join`);

      expect([banned, hidden, missing].map((r) => r.status)).toEqual([403, 404, 404]);
      expect((banned.body as { error: { code: string } }).error.code).toBe('BANNED');
    });

    it('reactivates the same row as member after the user left', async () => {
      const ada = await signIn('ada');
      const bo = await signIn('bo');
      const serverId = await create(ada, 'Lab');
      await call(bo, 'POST', `/api/servers/${serverId}/join`);
      await database.db
        .update(membership)
        .set({ role: 'admin', state: 'left' })
        .where(eq(membership.userId, await userId('bo')));
      const rowsBefore = await database.db.select().from(membership);

      const rejoined = await call(bo, 'POST', `/api/servers/${serverId}/join`);
      const rowsAfter = await database.db.select().from(membership);

      expect(rejoined.body).toMatchObject({ role: 'member' });
      expect(rowsAfter.map((row) => row.id).sort((a, b) => a.localeCompare(b))).toEqual(
        rowsBefore.map((row) => row.id).sort((a, b) => a.localeCompare(b)),
      );
      expect(rowsAfter.filter((row) => row.state === 'active')).toHaveLength(2);
    });
  });

  describe('directory', () => {
    it('lists public active servers by name then id with a working cursor', async () => {
      const ada = await signIn('ada');
      await create(ada, 'Beta');
      await create(ada, 'Alpha');
      await create(ada, 'Alpha');
      await create(ada, 'Secret', 'invite_only');
      const disabled = await create(ada, 'Gamma');
      await database.db.update(server).set({ status: 'disabled' }).where(eq(server.id, disabled));
      type Page = { items: { name: string; id: string }[]; nextCursor: string | null };

      const first = (await call(ada, 'GET', '/api/directory?limit=2')).body as Page;
      const second = (
        await call(ada, 'GET', `/api/directory?limit=2&cursor=${first.nextCursor ?? ''}`)
      ).body as Page;

      expect(first.items.map((item) => item.name)).toEqual(['Alpha', 'Alpha']);
      expect(first.items.map((item) => item.id)).toEqual(
        first.items.map((item) => item.id).sort((a, b) => a.localeCompare(b)),
      );
      expect(second).toMatchObject({ items: [{ name: 'Beta' }], nextCursor: null });
    });
  });

  describe('rename and delete', () => {
    it('lets an admin rename but not a member, and only the owner delete', async () => {
      const ada = await signIn('ada');
      const bo = await signIn('bo');
      const cy = await signIn('cy');
      const serverId = await create(ada, 'Lab');
      await call(bo, 'POST', `/api/servers/${serverId}/join`);
      await call(cy, 'POST', `/api/servers/${serverId}/join`);
      await database.db
        .update(membership)
        .set({ role: 'admin' })
        .where(eq(membership.userId, await userId('bo')));
      const url = `/api/servers/${serverId}`;

      const byMember = await call(cy, 'PATCH', url, { name: 'Nope' });
      const byAdmin = await call(bo, 'PATCH', url, { name: 'Renamed' });
      const deleteByAdmin = await call(bo, 'DELETE', url);
      const deleteByOwner = await call(ada, 'DELETE', url);

      expect(byMember.status).toBe(403);
      expect(byAdmin.body).toMatchObject({ name: 'Renamed' });
      expect(deleteByAdmin.status).toBe(403);
      expect(deleteByOwner.status).toBe(204);
    });

    it('answers NOT_FOUND to read, join and member list after delete and audits each write once', async () => {
      const ada = await signIn('ada');
      const bo = await signIn('bo');
      const serverId = await create(ada, 'Lab');
      await call(ada, 'PATCH', `/api/servers/${serverId}`, { visibility: 'invite_only' });
      await call(ada, 'DELETE', `/api/servers/${serverId}`);

      const results = await Promise.all([
        call(ada, 'GET', `/api/servers/${serverId}`),
        call(bo, 'POST', `/api/servers/${serverId}/join`),
        call(ada, 'GET', `/api/servers/${serverId}/members`),
      ]);

      expect(results.map((result) => result.status)).toEqual([404, 404, 404]);
      expect(await auditActions(serverId)).toEqual([
        'server.create',
        'server.delete',
        'server.update',
      ]);
      const update = (
        await database.db.select().from(auditEntry).where(eq(auditEntry.action, 'server.update'))
      )[0];
      expect(update).toMatchObject({
        before: { visibility: 'public' },
        after: { visibility: 'invite_only' },
      });
    });
  });

  it('lists active members by id with a cursor', async () => {
    const ada = await signIn('ada');
    const bo = await signIn('bo');
    const serverId = await create(ada, 'Lab');
    await call(bo, 'POST', `/api/servers/${serverId}/join`);
    type Page = { items: { userId: string; role: string }[]; nextCursor: string | null };

    const first = (await call(ada, 'GET', `/api/servers/${serverId}/members?limit=1`)).body as Page;
    const second = (
      await call(
        ada,
        'GET',
        `/api/servers/${serverId}/members?limit=1&cursor=${first.nextCursor ?? ''}`,
      )
    ).body as Page;
    const outsider = await call(await signIn('di'), 'GET', `/api/servers/${serverId}/members`);

    expect(
      [...first.items, ...second.items].map((m) => m.role).sort((a, b) => a.localeCompare(b)),
    ).toEqual(['member', 'owner']);
    expect(second.nextCursor).toBeNull();
    expect(outsider.status).toBe(404);
  });
});
