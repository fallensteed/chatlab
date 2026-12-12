import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Queryable } from '../../src/db/client';
import { createAdmin } from '../../src/modules/admin';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { channel, channelMember } from '../../src/modules/channels';
import { appUser, createIdentity } from '../../src/modules/identity';
import type { OidcClient } from '../../src/modules/identity/domain/ports';
import type { RealtimeBus } from '../../src/modules/realtime';
import { server } from '../../src/modules/servers';
import { membership } from '../../src/modules/servers/adapters/schema';
import { closeTestApps, PUBLIC_ORIGIN, testApp } from '../support/app';
import { useTestDatabase } from '../support/db';

const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};
const silentBus: RealtimeBus<Queryable> = {
  publish: () => Promise.resolve(),
  subscribe: () => Promise.resolve(() => Promise.resolve()),
};
const START = Date.parse('2026-01-01T00:00:00Z');
const MINUTE = 60_000;

interface AuditPage {
  items: { id: string; action: string; targetType: string; before: unknown; after: unknown }[];
  nextCursor: string | null;
}

describe('audit reads', () => {
  const database = useTestDatabase();
  let app: FastifyInstance;
  let signIn: (name: string) => Promise<string>;
  let tick = 0;

  beforeEach(async () => {
    tick = 0;
    const identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: ['root'] },
      oidc: unusedOidc,
    });
    const admin = createAdmin(database.db, {
      bus: silentBus,
      requireSession: identity.requireSession,
      sessionOf: identity.sessionOf,
    });
    app = await testApp({
      routes: (instance) => {
        admin.registerRoutes(instance);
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

  async function get(token: string, url: string): Promise<{ status: number; body: AuditPage }> {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
    });
    return { status: response.statusCode, body: JSON.parse(response.body) as AuditPage };
  }

  async function userId(name: string): Promise<string> {
    const [user] = await database.db.select().from(appUser).where(eq(appUser.displayName, name));
    return user?.id ?? '';
  }

  async function world() {
    const tokens = {
      owner: await signIn('owner'),
      admin: await signIn('admin'),
      member: await signIn('member'),
      root: await signIn('root'),
    };
    const ids = {
      owner: await userId('owner'),
      admin: await userId('admin'),
      member: await userId('member'),
    };
    const at = new Date(START);
    const [created] = await database.db
      .insert(server)
      .values({
        name: 'Lab',
        visibility: 'public',
        createdBy: ids.owner,
        createdAt: at,
        updatedAt: at,
      })
      .returning();
    const serverId = created?.id ?? '';
    const roles = [
      ['owner', 'owner'],
      ['admin', 'admin'],
      ['member', 'member'],
    ] as const;
    for (const [name, role] of roles) {
      await database.db.insert(membership).values({
        serverId,
        userId: ids[name],
        role,
        state: 'active',
        joinedAt: at,
        updatedAt: at,
      });
    }
    return { tokens, ids, serverId };
  }

  async function addChannel(serverId: string, name: string, visibility: 'public' | 'private') {
    const at = new Date(START);
    const [created] = await database.db
      .insert(channel)
      .values({ serverId, name, visibility, position: tick, createdAt: at, updatedAt: at })
      .returning();
    return created?.id ?? '';
  }

  async function record(serverId: string, action: string, channelId?: string, detail?: object) {
    tick += 1;
    await database.db.insert(auditEntry).values({
      at: new Date(START + tick * MINUTE),
      serverId,
      action,
      targetType: 'channel',
      ...(channelId && { channelId, targetId: channelId }),
      ...(detail && { after: detail }),
      requestId: 'test',
    });
  }

  const actions = (page: AuditPage): string[] => page.items.map((item) => item.action);

  it('hides private channel entries from an admin who is not a ChannelMember, until added', async () => {
    const { tokens, ids, serverId } = await world();
    const secret = await addChannel(serverId, 'secret', 'private');
    await record(serverId, 'channelMember.add', secret);
    await record(serverId, 'message.delete', secret);
    await record(serverId, 'server.update');
    const url = `/api/servers/${serverId}/audit`;

    expect(actions((await get(tokens.admin, url)).body)).toEqual(['server.update']);
    expect(actions((await get(tokens.owner, url)).body)).toHaveLength(3);

    const at = new Date(START);
    await database.db
      .insert(channelMember)
      .values({ serverId, channelId: secret, userId: ids.admin, addedBy: ids.owner, addedAt: at });
    expect(actions((await get(tokens.admin, url)).body)).toHaveLength(3);
  });

  it('shows admins entries of public channels, deleted or not, but not of purged ones', async () => {
    const { tokens, serverId } = await world();
    const open = await addChannel(serverId, 'open', 'public');
    await record(serverId, 'channel.create', open);
    await record(serverId, 'channel.create', '0198a000-0000-7000-8000-000000000000');
    await database.db
      .update(channel)
      .set({ deletedAt: new Date(START) })
      .where(eq(channel.id, open));

    const page = (await get(tokens.admin, `/api/servers/${serverId}/audit`)).body;

    expect(actions(page)).toEqual(['channel.create']);
  });

  it('refuses ordinary members', async () => {
    const { tokens, serverId } = await world();

    const response = await get(tokens.member, `/api/servers/${serverId}/audit`);

    expect(response.status).toBe(403);
  });

  it('returns full pages and a correct nextCursor when hidden entries are mixed in', async () => {
    const { tokens, serverId } = await world();
    const secret = await addChannel(serverId, 'secret', 'private');
    for (let index = 0; index < 3; index += 1) {
      await record(serverId, `visible.${String(index)}`);
      await record(serverId, 'hidden', secret);
    }
    const url = `/api/servers/${serverId}/audit?limit=2`;

    const first = (await get(tokens.admin, url)).body;
    const second = (await get(tokens.admin, `${url}&cursor=${first.nextCursor ?? ''}`)).body;

    expect(actions(first)).toEqual(['visible.2', 'visible.1']);
    expect(actions(second)).toEqual(['visible.0']);
    expect(second.nextCursor).toBeNull();
  });

  it('lists every entry for app admins and strips object keys and source addresses', async () => {
    const { tokens, serverId } = await world();
    const secret = await addChannel(serverId, 'secret', 'private');
    await record(serverId, 'upload.create', secret, { objectKey: 'k/1', size: 3 });

    const response = await get(tokens.root, '/api/admin/audit');
    const forbidden = await get(tokens.owner, '/api/admin/audit');

    const upload = response.body.items.find((item) => item.action === 'upload.create');

    expect(upload?.after).toEqual({ size: 3 });
    expect(JSON.stringify(response.body)).not.toMatch(/objectKey|sourceAddress|source_address/);
    expect(forbidden.status).toBe(403);
  });
});
