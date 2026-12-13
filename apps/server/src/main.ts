import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { loadConfig, type Config } from './config';
import { connectDatabase, type Database, type Queryable } from './db/client';
import { applyMigrations } from './db/migrate';
import { createJobRunner, registeredJobs, type JobRunner } from './jobs';
import { createIdentity, type Identity } from './modules/identity';
import { createAdmin } from './modules/admin';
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
  const admin = createAdmin(db, { ...session, bus });
  const servers = createServers(db, {
    ...session,
    bus,
    creationPolicy: admin.creationPolicy,
    membershipEndedHook: channels.membershipEndedHook,
    inviteAcceptRateLimitPerMinute: config.inviteAcceptRateLimitPerMinute,
  });
  const messaging = createMessaging(db, {
    ...session,
    bus,
    attachments: createAttachmentStore,
    sendRateLimitPerMinute: config.messageSendRateLimitPerMinute,
    eventRetentionHours: config.eventRetentionHours,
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
  return { channels, servers, messaging, realtime, files, admin };
}

function createBusFor(config: Config): RealtimeBus<Queryable> {
  return createPgBus({
    connectionString: config.databaseUrl,
    onError: (error) => process.stderr.write(`realtime bus: ${String(error)}\n`),
  });
}

/** The periodic jobs of the modules that were wired; failures go to stderr. */
function createRunnerFor(
  db: Database,
  identity: Identity,
  modules: ReturnType<typeof createFeatureModules>,
): JobRunner {
  return createJobRunner(db, {
    jobs: registeredJobs({
      cleanUpSessions: identity.cleanUpSessions,
      expireUploads: modules.files?.expireUploads,
      pruneEvents: modules.messaging.pruneEvents,
    }),
    onError: (jobName, error) => process.stderr.write(`job ${jobName} failed: ${String(error)}\n`),
  });
}

/**
 * Starts the server from an environment: unless MIGRATE_ON_START is false, pending
 * migrations run before anything listens.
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
  const ownerUrl = config.migrateOnStart ? config.databaseMigrationUrl : undefined;
  if (ownerUrl !== undefined) await applyMigrations(ownerUrl); // owner role; closes after
  const database = connectDatabase(config.databaseUrl);
  const bus = createBusFor(config);
  const identity = createIdentity(database.db, { appAdmin: config.appAdmin, oidc, bus });
  const modules = createFeatureModules(config, database.db, identity, bus);
  const stopRealtime = await modules.realtime.start();
  const jobs = createRunnerFor(database.db, identity, modules);
  const app = await buildApp({
    config,
    ping: async () => {
      await database.pool.query('select 1');
    },
    routes: (instance) => {
      identity.registerRoutes(instance);
      modules.servers.registerRoutes(instance);
      modules.admin.registerRoutes(instance);
      modules.channels.registerRoutes(instance);
      modules.messaging.registerRoutes(instance);
      modules.files?.registerRoutes(instance);
      modules.realtime.registerRoutes(instance);
      instance.addHook('onClose', async () => {
        await jobs.stop();
        await stopRealtime();
        await database.close();
      });
    },
  });
  await app.listen({ host: config.host, port: config.port });
  jobs.start();
  return app;
}
