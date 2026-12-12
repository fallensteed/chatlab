import type { FastifyInstance } from 'fastify';
import type { HealthResponse } from '@chatlab/contracts';
import { ApiError } from './errors';

export type DatabasePing = () => Promise<void>;

/** Registers `/healthz` (process alive) and `/readyz` (database reachable). */
export function registerHealthRoutes(app: FastifyInstance, ping: DatabasePing): void {
  const ok: HealthResponse = { status: 'ok' };
  app.get('/healthz', { config: { action: 'health.read' } }, () => ok);
  app.get('/readyz', { config: { action: 'health.read' } }, async (request) => {
    try {
      await ping();
    } catch (error) {
      request.log.warn({ err: error }, 'database ping failed');
      throw new ApiError('UNAVAILABLE', 'Database unavailable');
    }
    return ok;
  });
}
