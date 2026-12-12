import { silentBus } from './silent-bus';
import { createReadStateReader } from '../../src/modules/messaging';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createChannels } from '../../src/modules/channels';
import { appUser, createIdentity } from '../../src/modules/identity';
import type { OidcClient } from '../../src/modules/identity/domain/ports';
import { createServers, type MembershipEndedHook } from '../../src/modules/servers';
import { membership } from '../../src/modules/servers/adapters/schema';
import type { Database } from '../../src/db/client';
import { PUBLIC_ORIGIN, testApp } from './app';

const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};

export interface Answer {
  status: number;
  body: Record<string, unknown> | null;
}

export type MemberRole = 'owner' | 'admin' | 'moderator' | 'member';

type Identity = ReturnType<typeof createIdentity>;

async function wiredApp(db: Database, identity: Identity, hook?: MembershipEndedHook) {
  const options = { requireSession: identity.requireSession, sessionOf: identity.sessionOf };
  const channels = createChannels(db, {
    bus: silentBus,
    ...options,
    channelWriteRateLimitPerMinute: 500,
    readState: createReadStateReader(db),
  });
  const servers = createServers(db, {
    bus: silentBus,
    ...options,
    creationPolicy: { current: () => Promise.resolve('everyone') },
    membershipEndedHook: hook ?? channels.membershipEndedHook,
    inviteAcceptRateLimitPerMinute: 100,
  });
  const app: FastifyInstance = await testApp({
    routes: (instance) => {
      servers.registerRoutes(instance);
      channels.registerRoutes(instance);
    },
  });
  return app;
}

function signInAs(identity: Identity) {
  const tokens = new Map<string, string>();
  return async (name: string): Promise<string> => {
    const known = tokens.get(name);
    if (known) return known;
    const result = await identity.signInUser({
      issuer: ISSUER,
      subject: name,
      claims: { name },
      requestId: 'test',
      sourceAddress: '127.0.0.1',
    });
    if (!result.ok) throw new Error('sign-in failed');
    tokens.set(name, result.token);
    return result.token;
  };
}

function caller(app: FastifyInstance, signIn: (name: string) => Promise<string>) {
  return async (who: string, method: string, url: string, payload?: object): Promise<Answer> => {
    const response = await app.inject({
      method: method as 'GET',
      url,
      headers: { cookie: `${COOKIE}=${await signIn(who)}`, origin: PUBLIC_ORIGIN },
      ...(payload && { payload }),
    });
    return {
      status: response.statusCode,
      body: response.body ? (JSON.parse(response.body) as Record<string, unknown>) : null,
    };
  };
}

const idOf = (answer: Answer): string => String(answer.body?.['id']);

/** The wired app (servers, channels, identity) on the test database, with sign-in helpers. */
export async function wiredWorld(db: Database, hook?: MembershipEndedHook) {
  const identity = createIdentity(db, {
    bus: silentBus,
    appAdmin: { subjects: [] },
    oidc: unusedOidc,
  });
  const app = await wiredApp(db, identity, hook);
  const signIn = signInAs(identity);
  const call = caller(app, signIn);
  async function userId(name: string): Promise<string> {
    await signIn(name);
    const [user] = await db.select().from(appUser).where(eq(appUser.displayName, name));
    return user?.id ?? '';
  }
  async function setRole(serverId: string, name: string, role: MemberRole): Promise<void> {
    await db
      .update(membership)
      .set({ role })
      .where(and(eq(membership.serverId, serverId), eq(membership.userId, await userId(name))));
  }
  /** A server owned by `owner`; one member per role (named `<role>-<server>`), all joined. */
  async function serverWithFourRoles(name: string, visibility: 'public' | 'invite_only') {
    const owner = `owner-${name}`;
    const serverId = idOf(await call(owner, 'POST', '/api/servers', { name, visibility }));
    const invite = await call(owner, 'POST', `/api/servers/${serverId}/invites`, {});
    const code = String(invite.body?.['code']);
    const people = { owner } as Record<MemberRole, string>;
    for (const role of ['admin', 'moderator', 'member'] as const) {
      const person = `${role}-${name}`;
      await call(person, 'POST', '/api/invites/accept', { code });
      await setRole(serverId, person, role);
      people[role] = person;
    }
    return { serverId, people, inviteId: idOf(invite) };
  }
  return { app, signIn, call, userId, setRole, idOf, serverWithFourRoles };
}

/** Makes two answers comparable: the request id differs on every call. */
export function withoutRequestId(answer: Answer): string {
  return JSON.stringify(answer, (key, value: unknown) => (key === 'requestId' ? undefined : value));
}
