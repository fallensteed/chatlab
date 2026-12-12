import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { loadConfig } from './config';
import { connectDatabase } from './db/client';
import { applyMigrations } from './db/migrate';
import { createIdentity } from './modules/identity';
import { createChannels } from './modules/channels';
import { createServers } from './modules/servers';
import { createOidcClient } from './modules/identity/adapters/oidc-client';

const CALLBACK_PATH = '/api/auth/callback';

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
  const identity = createIdentity(database.db, { appAdmin: config.appAdmin, oidc });
  const channels = createChannels(database.db, {
    channelWriteRateLimitPerMinute: config.channelWriteRateLimitPerMinute,
    requireSession: identity.requireSession,
    sessionOf: identity.sessionOf,
  });
  const servers = createServers(database.db, {
    creationPolicy: { current: () => Promise.resolve('everyone') }, // ADR-018 item 3 until Phase 6
    membershipEndedHook: channels.membershipEndedHook,
    inviteAcceptRateLimitPerMinute: config.inviteAcceptRateLimitPerMinute,
    requireSession: identity.requireSession,
    sessionOf: identity.sessionOf,
  });
  const app = await buildApp({
    config,
    ping: async () => {
      await database.pool.query('select 1');
    },
    routes: (instance) => {
      identity.registerRoutes(instance);
      servers.registerRoutes(instance);
      channels.registerRoutes(instance);
    },
  });
  app.addHook('onClose', () => database.close());
  await app.listen({ host: '127.0.0.1', port: config.port });
  return app;
}
