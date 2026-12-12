import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { loadConfig, type Config } from './config';
import { connectDatabase, type Database, type Queryable } from './db/client';
import { applyMigrations } from './db/migrate';
import { createIdentity, type Identity } from './modules/identity';
import { createChannels } from './modules/channels';
import { createAttachmentStore, createFiles, createS3ObjectStore } from './modules/files';
import { createMessaging, createReadStateReader } from './modules/messaging';
import { createPgBus, createRealtime, type RealtimeBus } from './modules/realtime';
import { createServers } from './modules/servers';
import { createOidcClient } from './modules/identity/adapters/oidc-client';

const CALLBACK_PATH = '/api/auth/callback';

/** The files module needs an object store; without S3 configuration it is left out. */
function createFilesWhenStored(
  config: Config,
  db: Database,
  session: Pick<Identity, 'requireSession' | 'sessionOf'>,
) {
  if (!config.s3) return undefined;
  return createFiles(db, {
    ...session,
    objectStore: createS3ObjectStore(config.s3),
    uploads: config.uploads,
  });
}

/** Wires the modules that build on a signed-in session; servers need channels' membership hook. */
function createFeatureModules(
  config: Config,
  db: Database,
  identity: Identity,
  bus: RealtimeBus<Queryable>,
) {
  const session = { requireSession: identity.requireSession, sessionOf: identity.sessionOf };
  const channels = createChannels(db, {
    ...session,
    bus,
    channelWriteRateLimitPerMinute: config.channelWriteRateLimitPerMinute,
    readState: createReadStateReader(db),
  });
  const servers = createServers(db, {
    ...session,
    bus,
    creationPolicy: { current: () => Promise.resolve('everyone') }, // ADR-018 item 3 until Phase 6
    membershipEndedHook: channels.membershipEndedHook,
    inviteAcceptRateLimitPerMinute: config.inviteAcceptRateLimitPerMinute,
  });
  const messaging = createMessaging(db, {
    ...session,
    bus,
    attachments: createAttachmentStore,
    sendRateLimitPerMinute: config.messageSendRateLimitPerMinute,
  });
  const realtime = createRealtime(db, {
    ...session,
    bus,
    isSessionUsable: identity.isSessionUsable,
    timeline: messaging.timeline,
    readState: createReadStateReader(db),
    publicOrigin: config.publicOrigin,
    limits: config.realtime,
  });
  const files = createFilesWhenStored(config, db, session);
  return { channels, servers, messaging, realtime, files };
}

/**
 * Starts the server from an environment: pending migrations run before anything listens.
 * Closing the app also closes the database.
 */
export async function start(env: Record<string, string | undefined>): Promise<FastifyInstance> {
  const config = loadConfig(env);
  const oidc = createOidcClient({
    issuer: config.oidcIssuer,
    clientId: config.oidcClientId,
    clientSecret: config.oidcClientSecret,
    redirectUri: `${config.publicOrigin}${CALLBACK_PATH}`,
  });
  await applyMigrations(config.databaseUrl);
  const database = connectDatabase(config.databaseUrl);
  const bus = createPgBus({
    connectionString: config.databaseUrl,
    onError: (error) => process.stderr.write(`realtime bus: ${String(error)}\n`),
  });
  const identity = createIdentity(database.db, { appAdmin: config.appAdmin, oidc, bus });
  const modules = createFeatureModules(config, database.db, identity, bus);
  const stopRealtime = await modules.realtime.start();
  const app = await buildApp({
    config,
    ping: async () => {
      await database.pool.query('select 1');
    },
    routes: (instance) => {
      identity.registerRoutes(instance);
      modules.servers.registerRoutes(instance);
      modules.channels.registerRoutes(instance);
      modules.messaging.registerRoutes(instance);
      modules.files?.registerRoutes(instance);
      modules.realtime.registerRoutes(instance);
      instance.addHook('onClose', async () => {
        await stopRealtime();
        await database.close();
      });
    },
  });
  await app.listen({ host: '127.0.0.1', port: config.port });
  return app;
}
