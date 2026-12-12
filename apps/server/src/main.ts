import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { loadConfig } from './config';
import { connectDatabase } from './db/client';

/** Starts the server from an environment; closing the app also closes the database. */
export async function start(env: Record<string, string | undefined>): Promise<FastifyInstance> {
  const config = loadConfig(env);
  const database = connectDatabase(config.databaseUrl);
  const app = await buildApp({
    config,
    ping: async () => {
      await database.pool.query('select 1');
    },
  });
  app.addHook('onClose', () => database.close());
  await app.listen({ host: '127.0.0.1', port: config.port });
  return app;
}
