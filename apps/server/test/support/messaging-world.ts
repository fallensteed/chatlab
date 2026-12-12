import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Database, Queryable } from '../../src/db/client';
import {
  createAttachmentStore,
  createFiles,
  type Files,
  type ObjectStore,
} from '../../src/modules/files';
import { createAdmin } from '../../src/modules/admin';
import { createChannels } from '../../src/modules/channels';
import { appUser, createIdentity, type Identity } from '../../src/modules/identity';
import type { OidcClient } from '../../src/modules/identity/domain/ports';
import {
  createMessaging,
  createReadStateReader,
  type Messaging,
} from '../../src/modules/messaging';
import {
  createPgBus,
  createRealtime,
  type Notification,
  type RealtimeBus,
} from '../../src/modules/realtime';
import { createServers } from '../../src/modules/servers';
import { membership } from '../../src/modules/servers/adapters/schema';
import { PUBLIC_ORIGIN, testApp } from './app';
import type { Config } from '../../src/config';
import { workerAppUrl } from './db';
import { testConfig } from './app';
import { openSocket, type OpenedSocket, type SocketOptions } from './ws-client';

const DEFAULT_SEND_LIMIT = 500;
const ISSUER = 'https://issuer.example';
const COOKIE = 'chatlab_session';
const unusedOidc: OidcClient = {
  authorizationUrl: () => Promise.reject(new Error('OIDC is not used in these tests')),
  exchange: () => Promise.reject(new Error('OIDC is not used in these tests')),
};

type TestDatabase = { db: Database; adminUrl: string };

export interface Reply {
  status: number;
  body: Record<string, unknown> | null;
}

export interface MessagingWorld {
  app: FastifyInstance;
  messaging: Messaging;
  identity: Identity;
  /** Present when the world was built with an object store. */
  files: Files | undefined;
  /** Notifications the bus delivered, in order. */
  heard: Notification[];
  signIn(name: string): Promise<string>;
  call(token: string, method: string, url: string, payload?: object): Promise<Reply>;
  userId(name: string): Promise<string>;
  /** Starts listening and opens a WebSocket as the signed-in user behind `token`. */
  connect(token: string, options?: SocketOptions): Promise<OpenedSocket>;
  setRole(serverId: string, name: string, role: string): Promise<void>;
  /** Marks the named user an app admin; their sessions see it at the next request. */
  makeAppAdmin(name: string): Promise<void>;
  stop(): Promise<void>;
}

/** Wraps a bus so a channel-scope publish fails the transaction after it went out. */
export function failingAfterPublish(bus: RealtimeBus<Queryable>): RealtimeBus<Queryable> {
  return {
    subscribe: (handler) => bus.subscribe(handler),
    publish: async (tx, notification) => {
      await bus.publish(tx, notification);
      if (notification.scope !== 'channel') return;
      throw new Error('publish failed after pg_notify');
    },
  };
}

async function listenOn(bus: RealtimeBus<Queryable>) {
  const heard: Notification[] = [];
  const stop = await bus.subscribe({
    onNotification: (notification) => {
      heard.push(notification);
    },
    onReconnect: () => undefined,
  });
  return { heard, stop };
}

function identityOver(database: TestDatabase, bus: RealtimeBus<Queryable>): Identity {
  return createIdentity(database.db, { appAdmin: { subjects: [] }, oidc: unusedOidc, bus });
}

function wireModules(
  database: TestDatabase,
  bus: RealtimeBus<Queryable>,
  sendLimit: number,
  realtimeLimits: Config['realtime'],
  objectStore: ObjectStore | undefined,
) {
  const identity = identityOver(database, bus);
  const options = { requireSession: identity.requireSession, sessionOf: identity.sessionOf, bus };
  const channels = createChannels(database.db, {
    ...options,
    channelWriteRateLimitPerMinute: 50,
    readState: createReadStateReader(database.db),
  });
  const admin = createAdmin(database.db, options);
  const servers = createServers(database.db, {
    ...options,
    creationPolicy: admin.creationPolicy,
    membershipEndedHook: channels.membershipEndedHook,
    inviteAcceptRateLimitPerMinute: 10,
  });
  const messaging = createMessaging(database.db, {
    ...options,
    attachments: createAttachmentStore,
    sendRateLimitPerMinute: sendLimit,
    eventRetentionHours: testConfig().eventRetentionHours,
  });
  const realtime = createRealtime(database.db, {
    ...options,
    isSessionUsable: identity.isSessionUsable,
    timeline: messaging.timeline,
    readState: createReadStateReader(database.db),
    publicOrigin: PUBLIC_ORIGIN,
    limits: realtimeLimits,
  });
  const files = objectStore && filesOver(database, identity, objectStore);
  return { identity, servers, channels, messaging, realtime, files, admin };
}

function filesOver(database: TestDatabase, identity: Identity, objectStore: ObjectStore) {
  return createFiles(database.db, {
    requireSession: identity.requireSession,
    sessionOf: identity.sessionOf,
    objectStore,
    uploads: testConfig().uploads,
  });
}

async function signInAs(identity: Identity, name: string): Promise<string> {
  const result = await identity.signInUser({
    issuer: ISSUER,
    subject: name,
    claims: { name },
    requestId: 'test',
    sourceAddress: '127.0.0.1',
  });
  if (!result.ok) throw new Error('sign-in failed');
  return result.token;
}

async function userIdOf(db: Database, name: string): Promise<string> {
  const [user] = await db.select().from(appUser).where(eq(appUser.displayName, name));
  return user?.id ?? '';
}

async function setRoleOf(db: Database, serverId: string, name: string, role: string) {
  const userId = await userIdOf(db, name);
  await db
    .update(membership)
    .set({ role })
    .where(and(eq(membership.serverId, serverId), eq(membership.userId, userId)));
}

async function makeAppAdminOf(db: Database, name: string): Promise<void> {
  await db.update(appUser).set({ isAppAdmin: true }).where(eq(appUser.displayName, name));
}

async function callApp(
  app: FastifyInstance,
  token: string,
  method: string,
  url: string,
  payload?: object,
) {
  const response = await app.inject({
    method: method as 'GET',
    url,
    headers: { cookie: `${COOKIE}=${token}`, origin: PUBLIC_ORIGIN },
    ...(payload && { payload }),
  });
  const body = response.body ? (JSON.parse(response.body) as Record<string, unknown>) : null;
  return { status: response.statusCode, body };
}

/** Opens sockets against the app, which starts listening on a free port at the first call. */
function socketConnector(app: FastifyInstance): MessagingWorld['connect'] {
  let address: string | undefined;
  return async (token, options) => {
    address ??= await app.listen({ host: '127.0.0.1', port: 0 });
    return openSocket(`${address.replace('http', 'ws')}/api/ws`, token, options);
  };
}

function registerAll(wired: ReturnType<typeof wireModules>, instance: FastifyInstance): void {
  wired.identity.registerRoutes(instance);
  const { servers, admin, channels, messaging, files, realtime } = wired;
  for (const module of [servers, admin, channels, messaging, files, realtime]) {
    module?.registerRoutes(instance);
  }
}

/** Builds the app with identity, servers, channels and messaging over the test database. */
export async function messagingWorld(
  database: TestDatabase,
  wrapBus: (bus: RealtimeBus<Queryable>) => RealtimeBus<Queryable> = (bus) => bus,
  sendRateLimitPerMinute = DEFAULT_SEND_LIMIT,
  realtimeLimits: Partial<Config['realtime']> = {},
  objectStore?: ObjectStore,
): Promise<MessagingWorld> {
  const pgBus = createPgBus({ connectionString: workerAppUrl(), onError: () => undefined });
  const { heard, stop } = await listenOn(pgBus);
  const limits = { ...testConfig().realtime, ...realtimeLimits };
  const wired = wireModules(database, wrapBus(pgBus), sendRateLimitPerMinute, limits, objectStore);
  const { identity, messaging, realtime } = wired;
  const stopRealtime = await realtime.start();
  const app = await testApp({
    routes: (instance) => {
      registerAll(wired, instance);
    },
  });
  return {
    app,
    messaging,
    identity,
    files: wired.files,
    heard,
    signIn: (name) => signInAs(identity, name),
    call: (token, method, url, payload) => callApp(app, token, method, url, payload),
    userId: (name) => userIdOf(database.db, name),
    connect: socketConnector(app),
    setRole: (serverId, name, role) => setRoleOf(database.db, serverId, name, role),
    makeAppAdmin: (name) => makeAppAdminOf(database.db, name),
    stop: async () => {
      await stopRealtime();
      await stop();
    },
  };
}
