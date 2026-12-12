import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { session } from '../../src/modules/identity/adapters/schema';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { messagingWorld, type MessagingWorld } from '../support/messaging-world';

const SESSION_ENDED = 4401;
const NO_CONTENT = 204;
const keyOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idOf = (body: Record<string, unknown> | null): string => String(body?.['id']);

describe('app administration', () => {
  const database = useTestDatabase();
  let world: MessagingWorld;

  beforeEach(async () => {
    world = await messagingWorld(database);
  });
  afterEach(async () => {
    await world.stop();
    await closeTestApps();
  });

  /** root is an app admin; ada owns a public server "Lab" with a lobby; bob is a member. */
  async function setup() {
    const root = await world.signIn('root');
    await world.makeAppAdmin('root');
    const ada = await world.signIn('ada');
    const bob = await world.signIn('bob');
    const serverId = idOf(
      (await world.call(ada, 'POST', '/api/servers', { name: 'Lab', visibility: 'public' })).body,
    );
    await world.call(bob, 'POST', `/api/servers/${serverId}/join`);
    const lobby = idOf(
      (await world.call(ada, 'POST', `/api/servers/${serverId}/channels`, { name: 'lobby' })).body,
    );
    const watch = async (token: string) => {
      const socket = await world.connect(token);
      socket.send({ type: 'subscribe', channels: [{ channelId: lobby, lastSeq: null }] });
      await expect.poll(() => socket.ofType('subscribed')).toHaveLength(1);
      return socket;
    };
    const send = (n: number) =>
      world.call(ada, 'POST', `/api/channels/${lobby}/messages`, {
        clientKey: keyOf(n),
        body: `m${String(n)}`,
      });
    return { root, ada, bob, serverId, lobby, watch, send };
  }

  async function signInAgain(name: string): Promise<boolean> {
    const result = await world.identity.signInUser({
      issuer: 'https://issuer.example',
      subject: name,
      claims: { name },
      requestId: 'test',
      sourceAddress: '127.0.0.1',
    });
    return result.ok;
  }

  describe('disabling a user', () => {
    it('ends their sessions and sockets, answers USER_DISABLED, and enabling lets them sign in again', async () => {
      const { root, bob } = await setup();
      const bobId = await world.userId('bob');
      const socket = await world.connect(bob);

      const disabled = await world.call(root, 'POST', `/api/admin/users/${bobId}/disable`);

      expect(disabled.status).toBe(NO_CONTENT);
      expect(await socket.closed).toBe(SESSION_ENDED);
      expect(socket.ofType('sessionRevoked')[0]?.payload).toEqual({ reason: 'disabled' });
      const active = await database.db
        .select()
        .from(session)
        .where(and(eq(session.userId, bobId), eq(session.state, 'active')));
      expect(active).toEqual([]);
      expect(await world.call(bob, 'GET', '/api/me')).toMatchObject({
        status: 403,
        body: { error: { code: 'USER_DISABLED' } },
      });
      expect(await signInAgain('bob')).toBe(false);

      await world.call(root, 'POST', `/api/admin/users/${bobId}/enable`);

      expect(await signInAgain('bob')).toBe(true);
    });

    it('refuses an app admin disabling themselves with FORBIDDEN', async () => {
      const { root } = await setup();
      const rootId = await world.userId('root');

      const reply = await world.call(root, 'POST', `/api/admin/users/${rootId}/disable`);

      expect(reply).toMatchObject({ status: 403, body: { error: { code: 'FORBIDDEN' } } });
      expect((await world.call(root, 'GET', '/api/me')).status).toBe(200);
    });

    it('answers NOT_FOUND for an unknown user', async () => {
      const { root } = await setup();

      const reply = await world.call(root, 'POST', `/api/admin/users/${keyOf(9)}/disable`);

      expect(reply).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
    });

    it('lists users with email and status, oldest first, and pages', async () => {
      const { root } = await setup();

      const first = await world.call(root, 'GET', '/api/admin/users?limit=2');
      const next = await world.call(
        root,
        'GET',
        `/api/admin/users?limit=2&cursor=${String(first.body?.['nextCursor'])}`,
      );

      const names = (reply: typeof first) =>
        (reply.body?.['items'] as { displayName: string }[]).map((item) => item.displayName);
      expect(names(first)).toEqual(['root', 'ada']);
      expect(names(next)).toEqual(['bob']);
      expect((first.body?.['items'] as object[])[0]).toEqual({
        id: expect.any(String) as string,
        displayName: 'root',
        email: null,
        status: 'active',
        isAppAdmin: true,
      });
    });
  });

  describe('the server creation setting', () => {
    it('reads "everyone" by default and, once set to "app_admins", refuses a non-admin and lets an app admin create', async () => {
      const { root, bob } = await setup();
      const create = (token: string) =>
        world.call(token, 'POST', '/api/servers', { name: 'Two', visibility: 'public' });

      const before = await world.call(root, 'GET', '/api/admin/settings');
      const update = await world.call(root, 'PATCH', '/api/admin/settings', {
        serverCreation: 'app_admins',
      });

      expect(before.body).toEqual({ serverCreation: 'everyone' });
      expect(update).toMatchObject({ status: 200, body: { serverCreation: 'app_admins' } });
      expect(await create(bob)).toMatchObject({
        status: 403,
        body: { error: { code: 'FORBIDDEN' } },
      });
      expect((await create(root)).status).toBe(201);
      expect((await world.call(root, 'GET', '/api/admin/settings')).body).toEqual({
        serverCreation: 'app_admins',
      });
    });

    it('refuses a value outside the two policies', async () => {
      const { root } = await setup();

      const reply = await world.call(root, 'PATCH', '/api/admin/settings', {
        serverCreation: 'nobody',
      });

      expect(reply.status).toBe(400);
    });
  });

  describe('disabling a server', () => {
    it('stops message events to its members, answers SERVER_DISABLED, and enabling restores them', async () => {
      const { root, bob, serverId, lobby, watch, send } = await setup();
      const socket = await watch(bob);
      await send(1);
      await expect.poll(() => socket.ofType('messageCreated')).toHaveLength(1);

      await world.call(root, 'POST', `/api/admin/servers/${serverId}/disable`);
      await expect.poll(() => socket.ofType('serverDeleted')).toHaveLength(1);
      await send(2);

      expect(socket.ofType('serverDeleted')[0]?.payload).toEqual({ reason: 'disabled' });
      expect(await world.call(bob, 'GET', `/api/servers/${serverId}`)).toMatchObject({
        status: 403,
        body: { error: { code: 'SERVER_DISABLED' } },
      });
      expect((await world.call(bob, 'GET', `/api/channels/${lobby}/messages`)).body).toMatchObject({
        error: { code: 'SERVER_DISABLED' },
      });
      expect(socket.ofType('messageCreated')).toHaveLength(1);

      await world.call(root, 'POST', `/api/admin/servers/${serverId}/enable`);
      const again = await watch(bob);

      await send(3);
      await expect.poll(() => again.ofType('messageCreated')).toHaveLength(1);
      expect((await world.call(bob, 'GET', `/api/servers/${serverId}`)).status).toBe(200);
    });

    it('lists servers with status and member count, and delete hides the server from members and the list', async () => {
      const { root, bob, ada, serverId, watch } = await setup();
      const socket = await watch(bob);

      const listed = await world.call(root, 'GET', '/api/admin/servers');
      const deleted = await world.call(root, 'DELETE', `/api/admin/servers/${serverId}`);

      expect((listed.body?.['items'] as object[])[0]).toEqual({
        id: serverId,
        name: 'Lab',
        visibility: 'public',
        status: 'active',
        memberCount: 2,
      });
      expect(deleted.status).toBe(NO_CONTENT);
      await expect.poll(() => socket.ofType('serverDeleted')).toHaveLength(1);
      expect(socket.ofType('serverDeleted')[0]?.payload).toEqual({ reason: 'deleted' });
      expect((await world.call(ada, 'GET', `/api/servers/${serverId}`)).status).toBe(404);
      expect((await world.call(root, 'GET', '/api/admin/servers')).body?.['items']).toEqual([]);
      expect(
        (await world.call(root, 'POST', `/api/admin/servers/${serverId}/disable`)).status,
      ).toBe(404);
    });
  });

  describe('audit entries', () => {
    const actions = [
      ['app.user.disable', 'user', 'POST', (ids: Ids) => `/api/admin/users/${ids.bob}/disable`],
      ['app.user.enable', 'user', 'POST', (ids: Ids) => `/api/admin/users/${ids.bob}/enable`],
      [
        'app.server.disable',
        'server',
        'POST',
        (ids: Ids) => `/api/admin/servers/${ids.server}/disable`,
      ],
      [
        'app.server.enable',
        'server',
        'POST',
        (ids: Ids) => `/api/admin/servers/${ids.server}/enable`,
      ],
      ['app.server.delete', 'server', 'DELETE', (ids: Ids) => `/api/admin/servers/${ids.server}`],
    ] as const;
    interface Ids {
      bob: string;
      server: string;
    }

    it.each(actions)(
      'writes one %s entry with actor, target, before and after',
      async (action, targetType, method, urlOf) => {
        const { root, serverId } = await setup();
        const ids = { bob: await world.userId('bob'), server: serverId };
        const rootId = await world.userId('root');
        if (action.endsWith('enable')) {
          const disable = action.replace('enable', 'disable');
          const row = actions.find(([name]) => name === disable);
          await world.call(root, 'POST', row ? row[3](ids) : '');
        }
        const known = await database.db
          .select()
          .from(auditEntry)
          .where(eq(auditEntry.action, action));

        const reply = await world.call(root, method, urlOf(ids));

        const entries = await database.db
          .select()
          .from(auditEntry)
          .where(eq(auditEntry.action, action));
        expect(reply.status).toBe(NO_CONTENT);
        expect(entries).toHaveLength(known.length + 1);
        const entry = entries.at(-1);
        expect(entry).toMatchObject({
          actorId: rootId,
          targetType,
          targetId: targetType === 'user' ? ids.bob : ids.server,
          serverId: null,
        });
        expect(entry?.before).toBeTruthy();
        expect(entry?.after).toBeTruthy();
      },
    );

    it('writes before and after of the setting for app.settings.update', async () => {
      const { root } = await setup();

      await world.call(root, 'PATCH', '/api/admin/settings', { serverCreation: 'app_admins' });

      const [entry] = await database.db
        .select()
        .from(auditEntry)
        .where(eq(auditEntry.action, 'app.settings.update'));
      expect(entry).toMatchObject({
        actorId: await world.userId('root'),
        targetType: 'setting',
        before: { serverCreation: 'everyone' },
        after: { serverCreation: 'app_admins' },
      });
    });
  });
});
