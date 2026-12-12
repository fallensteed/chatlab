import { silentBus } from './support/silent-bus';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createOidcClient } from '../src/modules/identity/adapters/oidc-client';
import { createIdentity } from '../src/modules/identity';
import { loginAttempt, session } from '../src/modules/identity/adapters/schema';
import {
  MOCK_CLIENT_ID,
  MOCK_CLIENT_SECRET,
  startMockIssuer,
  wellBehavedKnobs,
  type MockIssuer,
} from './support/mock-issuer';
import { captureLogs, closeTestApps, PUBLIC_ORIGIN, testApp, testConfig } from './support/app';
import { useTestDatabase } from './support/db';

const REDIRECT_URI = `${PUBLIC_ORIGIN}/api/auth/callback`;
const BINDING_COOKIE = 'chatlab_login_binding';
const SESSION_COOKIE = 'chatlab_session';
const ATTEMPT_LIFETIME_MS = 600_000;

describe('sign-in flow against the mock issuer', () => {
  const database = useTestDatabase();
  let mock: MockIssuer;
  let app: FastifyInstance;
  let now: Date;
  let logLines: string[];

  beforeAll(async () => {
    mock = await startMockIssuer();
  });
  afterAll(() => mock.close());
  beforeEach(async () => {
    Object.assign(mock.knobs, wellBehavedKnobs());
    mock.subject = 'subject-1';
    mock.claims = { name: 'Zora Quill', email: 'zora.quill@example.test' };
    now = new Date('2026-03-01T10:00:00Z');
    const logs = captureLogs();
    logLines = logs.lines;
    const identity = createIdentity(database.db, {
      bus: silentBus,
      appAdmin: { subjects: [] },
      now: () => now,
      oidc: createOidcClient({
        issuer: mock.issuer,
        clientId: MOCK_CLIENT_ID,
        clientSecret: MOCK_CLIENT_SECRET,
        redirectUri: REDIRECT_URI,
      }),
    });
    app = await testApp({
      config: testConfig({ logLevel: 'info' }),
      logStream: logs.stream,
      routes: (instance) => {
        identity.registerRoutes(instance);
      },
    });
  });
  afterEach(closeTestApps);

  const cookieValue = (setCookie: unknown, name: string): string => {
    const header = [setCookie]
      .flat()
      .map(String)
      .find((line) => line.startsWith(`${name}=`));
    return header?.slice(name.length + 1, header.indexOf(';')) ?? '';
  };

  /** Plays the browser through login and the issuer's authorize step. */
  async function login(returnTo?: string) {
    const query = returnTo === undefined ? '' : `?returnTo=${encodeURIComponent(returnTo)}`;
    const response = await app.inject({ method: 'GET', url: `/api/auth/login${query}` });
    const location = new URL(String(response.headers.location));
    const authorized = await fetch(location, { redirect: 'manual' });
    const callback = new URL(authorized.headers.get('location') ?? '');
    return {
      response,
      location,
      binding: cookieValue(response.headers['set-cookie'], BINDING_COOKIE),
      callbackPath: `${callback.pathname}${callback.search}`,
      callbackQuery: callback.searchParams,
    };
  }

  const callback = (path: string, binding?: string) =>
    app.inject({
      method: 'GET',
      url: path,
      headers: binding === undefined ? {} : { cookie: `${BINDING_COOKIE}=${binding}` },
    });

  async function auditReasons(): Promise<unknown[]> {
    const result = await database.db.execute(
      sql`SELECT after->>'reason' AS reason FROM audit_entry WHERE action = 'auth.signin.failed'`,
    );
    return result.rows.map((row) => row['reason']);
  }

  async function expectRefused(response: { statusCode: number; headers: Record<string, unknown> }) {
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/signin-failed');
    expect(cookieValue(response.headers['set-cookie'], SESSION_COOKIE)).toBe('');
    expect(await database.db.select().from(session)).toHaveLength(0);
  }

  it('signs the user in through the full code flow and /api/me answers them', async () => {
    const started = await login('/s/x/c/y?a=1');

    const finished = await callback(started.callbackPath, started.binding);

    expect(finished.statusCode).toBe(302);
    expect(finished.headers.location).toBe('/s/x/c/y?a=1');
    const token = cookieValue(finished.headers['set-cookie'], SESSION_COOKIE);
    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: `${SESSION_COOKIE}=${token}` },
    });
    expect(me.json()).toMatchObject({ displayName: 'Zora Quill', isAppAdmin: false });
  });

  it('sends the issuer the configured redirect URI and sets a hardened binding cookie', async () => {
    const started = await login();

    const header = String(started.response.headers['set-cookie']);
    expect(started.response.statusCode).toBe(302);
    expect(started.location.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/');
    expect(header).toContain('Max-Age=600');
    const [attempt] = await database.db.select().from(loginAttempt);
    expect(attempt?.expiresAt.getTime()).toBe(now.getTime() + ATTEMPT_LIFETIME_MS);
  });

  it('sends a returnTo of //evil.example back to / after sign-in', async () => {
    const started = await login('//evil.example');

    const finished = await callback(started.callbackPath, started.binding);

    expect(finished.headers.location).toBe('/');
  });

  it('refuses a tampered state and creates no session', async () => {
    const started = await login();
    const path = started.callbackPath.replace(/state=[^&]+/, 'state=tampered');

    const finished = await callback(path, started.binding);

    await expectRefused(finished);
    expect(await auditReasons()).toEqual(['attempt_unknown']);
  });

  it('refuses a callback from a browser without the binding cookie and burns the attempt', async () => {
    const started = await login();

    const finished = await callback(started.callbackPath);
    const retry = await callback(started.callbackPath, started.binding);

    await expectRefused(finished);
    await expectRefused(retry);
    expect(await auditReasons()).toEqual(['binding_mismatch', 'attempt_unknown']);
    expect(await database.db.select().from(loginAttempt)).toHaveLength(0);
  });

  it('refuses an expired attempt', async () => {
    const started = await login();
    now = new Date(now.getTime() + ATTEMPT_LIFETIME_MS + 1);

    const finished = await callback(started.callbackPath, started.binding);

    await expectRefused(finished);
    expect(await auditReasons()).toEqual(['attempt_expired']);
  });

  it('refuses a replayed callback', async () => {
    const started = await login();
    await callback(started.callbackPath, started.binding);

    const replay = await callback(started.callbackPath, started.binding);

    expect(replay.headers.location).toBe('/signin-failed');
    expect(await auditReasons()).toEqual(['attempt_unknown']);
  });

  it('refuses a callback without a query and one carrying an issuer error', async () => {
    const started = await login();

    const bare = await callback('/api/auth/callback', started.binding);
    const denied = await callback('/api/auth/callback?error=access_denied', started.binding);

    await expectRefused(bare);
    await expectRefused(denied);
  });

  it.each([
    ['an ID token with the wrong nonce', { wrongNonce: true }, 'token_invalid'],
    ['an issuer that reports an error', { authorizeError: true }, 'issuer_error'],
  ])('refuses %s', async (_name, knob, reason) => {
    Object.assign(mock.knobs, knob);
    const started = await login();

    const finished = await callback(started.callbackPath, started.binding);

    await expectRefused(finished);
    expect(await auditReasons()).toEqual([reason]);
  });

  it('refuses a disabled user', async () => {
    const first = await login();
    await callback(first.callbackPath, first.binding);
    await database.db.execute(sql`UPDATE app_user SET status = 'disabled'`);
    const started = await login();

    const finished = await callback(started.callbackPath, started.binding);

    expect(finished.headers.location).toBe('/signin-failed');
    expect(await auditReasons()).toContain('user_disabled');
  });

  it('writes no secret value of the flow to the logs', async () => {
    const started = await login();
    const [attempt] = await database.db.select().from(loginAttempt);
    const finished = await callback(started.callbackPath, started.binding);
    const secrets = [
      started.callbackQuery.get('code'),
      started.callbackQuery.get('state'),
      started.location.searchParams.get('nonce'),
      attempt?.codeVerifier,
      started.binding,
      cookieValue(finished.headers['set-cookie'], SESSION_COOKIE),
      'zora.quill@example.test',
      'Zora Quill',
    ];

    const logged = logLines.join('\n');

    expect(logged).toContain('/api/auth/callback');
    for (const secret of secrets) {
      expect(secret).toBeTruthy();
      expect(logged).not.toContain(String(secret));
    }
  });
});
