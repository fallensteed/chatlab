import Fastify, { type FastifyInstance } from 'fastify';
import type { HealthResponse } from '@chatlab/contracts';

/** Builds the HTTP application without listening, so tests can inject requests. */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify();
  app.get('/health', (): HealthResponse => ({ status: 'ok' }));
  await app.ready();
  return app;
}
