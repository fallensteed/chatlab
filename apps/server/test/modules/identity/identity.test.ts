import { silentBus } from '../../support/silent-bus';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createOidcClient } from '../../../src/modules/identity/adapters/oidc-client';
import { sessionOf } from '../../../src/modules/identity/http/session-hook';
import { createIdentity, type AppAdminConfig, type Identity } from '../../../src/modules/identity';
import { appUser, session } from '../../../src/modules/identity/adapters/schema';
import { sessionTokens } from '../../../src/modules/identity/adapters/session-tokens';
import { closeTestApps, PUBLIC_ORIGIN, testApp } from '../../support/app';
import { useTestDatabase } from '../../support/db';

const ISSUER = 'https://issuer.example';
const IDLE_MS = 3_600_000;
const ABSOLUTE_MS = 7_200_000;
const MINUTE_MS = 60_000;
const COOKIE = 'chatlab_session';
// Sign-in routes are covered by identity-flow.test.ts; this issuer is never contacted.
const unusedOidc = createOidcClient({
  issuer: 'http://127.0.0.1:1',
  clientId: 'chatlab',
  clientSecret: undefined,
  redirectUri: `${PUBLIC_ORIGIN}/api/auth/callback`,
});

const optionalToken = (token: string | undefined) =>
  token === undefined ? {} : { currentToken: token };
const errorCode = (response: { json(): unknown }): unknown =>
  (response.json() as { error: { code: string } }).error.code;

describe('identity sessions, /api/me and logout', () => {
  const database = useTestDatabase();
  let now: Date;
  let app: FastifyInstance;
  let identity: Identity;
  let appAdmin: AppAdminConfig;

  async function start(): Promise<void> {
    identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin,
      oidc: unusedOidc,
      now: () => now,
      idleTimeoutMs: IDLE_MS,
      absoluteTimeoutMs: ABSOLUTE_MS,
    });
    app = await testApp({
      routes: (instance) => {
        identity.registerRoutes(instance);
        instance.post(
          '/api/test/signin',
          { config: { action: 'auth.login' } },
          async (request, reply) => {
            const body = request.body as {
              subject: string;
              claims?: Record<string, unknown>;
              ip?: string;
            };
            const result = await identity.signInUser({
              issuer: ISSUER,
              subject: body.subject,
              claims: body.claims ?? {},
              ...optionalToken(identity.currentToken(request)),
              requestId: request.id,
              sourceAddress: body.ip ?? request.ip,
            });
            if (!result.ok) return reply.status(403).send(result);
            identity.setSessionCookie(reply, result.token);
            return reply.send({ ok: true });
          },
        );
      },
    });
  }

  beforeEach(async () => {
    now = new Date('2026-03-01T10:00:00Z');
    appAdmin = { subjects: [] };
    await start();
  });
  afterEach(closeTestApps);

  function cookieOf(response: { headers: Record<string, unknown> }): string {
    const header = String(response.headers['set-cookie']);
    return header.slice(`${COOKIE}=`.length, header.indexOf(';'));
  }

  async function signIn(
    body: Record<string, unknown>,
    existingCookie?: string,
  ): Promise<ReturnType<FastifyInstance['inject']>> {
    return app.inject({
      method: 'POST',
      url: '/api/test/signin',
      headers: {
        origin: PUBLIC_ORIGIN,
        'content-type': 'application/json',
        ...(existingCookie && { cookie: `${COOKIE}=${existingCookie}` }),
      },
      payload: body,
    });
  }

  async function auditRows(action: string): Promise<unknown[]> {
    const result = await database.db.execute(
      sql`SELECT host(source_address) AS source_address FROM audit_entry WHERE action = ${action}`,
    );
    return result.rows;
  }

  const get = (url: string, token: string) =>
    app.inject({ method: 'GET', url, headers: { cookie: `${COOKIE}=${token}` } });

  it('creates a user on first sign-in and updates the same user on the second', async () => {
    await signIn({ subject: 's1', claims: { name: 'Ann', email: 'a@x.test' } });
    const [first] = await database.db.select().from(appUser);

    await signIn({ subject: 's1', claims: { name: 'Anna', email: 'b@x.test' } });
    const users = await database.db.select().from(appUser);

    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ id: first?.id, displayName: 'Anna', email: 'b@x.test' });
  });

  it('sets a hardened cookie and stores only the hash of its value', async () => {
    const response = await signIn({ subject: 's1' });
    const header = String(response.headers['set-cookie']);
    const token = cookieOf(response);

    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/');
    expect(header).toContain(`Max-Age=${String(ABSOLUTE_MS / 1000)}`);
    const [row] = await database.db.select().from(session);
    expect(row?.tokenHash.equals(sessionTokens.hash(token))).toBe(true);
    expect(row?.tokenHash.toString('base64url')).not.toBe(token);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('revokes the session whose cookie came with sign-in and issues a different id', async () => {
    const first = cookieOf(await signIn({ subject: 's1' }));

    const second = cookieOf(await signIn({ subject: 's1' }, first));

    expect(second).not.toBe(first);
    expect((await get('/api/me', first)).statusCode).toBe(401);
    expect((await get('/api/me', second)).statusCode).toBe(200);
    const states = (await database.db.select().from(session))
      .map((row) => row.state)
      .sort((a, b) => a.localeCompare(b));
    expect(states).toEqual(['active', 'revoked']);
  });

  it('writes auth.signin.succeeded with the source address', async () => {
    await signIn({ subject: 's1', ip: '203.0.113.9' });

    const entries = await auditRows('auth.signin.succeeded');
    expect(entries).toEqual([{ source_address: '203.0.113.9' }]);
  });

  it('gives a disabled user no session', async () => {
    await signIn({ subject: 's1' });
    await database.db.update(appUser).set({ status: 'disabled' });

    const response = await signIn({ subject: 's1' });

    expect(response.statusCode).toBe(403);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await database.db.select().from(session)).toHaveLength(1);
  });

  it('answers /api/me with the profile, and USER_DISABLED once disabled', async () => {
    const token = cookieOf(await signIn({ subject: 's1', claims: { name: 'Ann' } }));

    const ok = await get('/api/me', token);
    await database.db.update(appUser).set({ status: 'disabled' });
    const disabled = await get('/api/me', token);

    expect(ok.json()).toMatchObject({ displayName: 'Ann', isAppAdmin: false });
    expect(disabled.statusCode).toBe(403);
    expect(errorCode(disabled)).toBe('USER_DISABLED');
  });

  it('answers 401 without a cookie or with an unknown one', async () => {
    const none = await app.inject({ method: 'GET', url: '/api/me' });
    const unknown = await get('/api/me', 'nope');

    expect([none.statusCode, unknown.statusCode]).toEqual([401, 401]);
    expect(errorCode(unknown)).toBe('UNAUTHENTICATED');
  });

  it.each([
    ['idle', IDLE_MS + MINUTE_MS],
    ['absolute', ABSOLUTE_MS + MINUTE_MS],
  ])('answers 401 and marks the row expired after the %s timeout', async (_name, elapsed) => {
    const token = cookieOf(await signIn({ subject: 's1' }));
    if (_name === 'absolute') {
      // keep the idle window alive so only the absolute limit has passed
      await database.db
        .update(session)
        .set({ idleExpiresAt: new Date(now.getTime() + 3 * ABSOLUTE_MS) });
    }
    now = new Date(now.getTime() + elapsed);

    const response = await get('/api/me', token);

    expect(response.statusCode).toBe(401);
    const [row] = await database.db.select().from(session);
    expect(row).toMatchObject({ state: 'expired', endedAt: now });
  });

  it('touches last_seen_at once a minute and never past the absolute expiry', async () => {
    const token = cookieOf(await signIn({ subject: 's1' }));
    const [created] = await database.db.select().from(session);

    now = new Date(now.getTime() + 30_000);
    await get('/api/me', token);
    const [skipped] = await database.db.select().from(session);
    now = new Date((created?.absoluteExpiresAt.getTime() ?? 0) - MINUTE_MS);
    await database.db.update(session).set({ idleExpiresAt: new Date(now.getTime() + MINUTE_MS) });
    await get('/api/me', token);
    const [touched] = await database.db.select().from(session);

    expect(skipped?.lastSeenAt).toEqual(created?.lastSeenAt);
    expect(touched?.lastSeenAt).toEqual(now);
    expect(touched?.idleExpiresAt).toEqual(created?.absoluteExpiresAt);
  });

  it('refuses logout without Origin and keeps the session active', async () => {
    const token = cookieOf(await signIn({ subject: 's1' }));

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: `${COOKIE}=${token}` },
    });

    expect(errorCode(response)).toBe('ORIGIN_REJECTED');
    expect((await get('/api/me', token)).statusCode).toBe(200);
  });

  it('logout revokes the session, clears the cookie, audits it, and the old cookie gets 401', async () => {
    const token = cookieOf(await signIn({ subject: 's1' }));

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
    });

    expect(response.statusCode).toBe(204);
    expect(String(response.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await get('/api/me', token)).statusCode).toBe(401);
    const entries = await auditRows('auth.signout');
    expect(entries).toEqual([{ source_address: '127.0.0.1' }]);
  });

  it('recomputes is_app_admin at every sign-in', async () => {
    appAdmin = { subjects: ['s1'] };
    await start();
    await signIn({ subject: 's1' });
    const [granted] = await database.db.select().from(appUser);

    appAdmin = { subjects: [] };
    await start();
    await signIn({ subject: 's1' });
    const [removed] = await database.db.select().from(appUser);

    expect([granted?.isAppAdmin, removed?.isAppAdmin]).toEqual([true, false]);
  });

  it('rolls back the whole sign-in when the audit write fails', async () => {
    const response = await signIn({ subject: 's1', ip: 'not-an-address' });

    expect(response.statusCode).toBe(500);
    expect(await database.db.select().from(appUser)).toHaveLength(0);
    expect(await database.db.select().from(session)).toHaveLength(0);
  });

  it('ignores an unknown session cookie at sign-in and finds ours among other cookies', async () => {
    const response = await signIn({ subject: 's1' }, 'unknown-token');
    const token = cookieOf(response);

    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: `theme=dark; ${COOKIE}=${token}; other=1` },
    });

    expect(me.statusCode).toBe(200);
    expect(await database.db.select().from(session)).toHaveLength(1);
  });

  it('uses 12 hour idle and 7 day absolute timeouts and the real clock by default', async () => {
    const defaults = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: [] },
      oidc: unusedOidc,
    });
    const before = Date.now();

    const result = await defaults.signInUser({
      issuer: ISSUER,
      subject: 's9',
      claims: {},
      requestId: 'r',
      sourceAddress: '127.0.0.1',
    });

    const [row] = await database.db.select().from(session);
    expect(result.ok).toBe(true);
    const idle = (row?.idleExpiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0);
    const absolute = (row?.absoluteExpiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0);
    expect(row?.createdAt.getTime()).toBeGreaterThanOrEqual(before);
    expect([idle, absolute]).toEqual([12 * 3_600_000, 7 * 24 * 3_600_000]);
  });

  it('sessionOf refuses a request that skipped the session hook', () => {
    expect(() => sessionOf({} as FastifyRequest)).toThrow('Sign in required');
  });
});
