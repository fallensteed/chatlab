import type { FastifyInstance } from 'fastify';
import type { MeReadResponse } from '@chatlab/contracts';
import { ApiError } from '../../../http/errors';
import { readMe } from '../domain/use-cases/read-me';
import { sessionOf, type RequireSession } from './session-hook';

/** `GET /api/me`: the caller's own profile. */
export function registerMeRoute(app: FastifyInstance, requireSession: RequireSession): void {
  app.get(
    '/api/me',
    { config: { action: 'me.read' }, preHandler: requireSession },
    (request): MeReadResponse => {
      const result = readMe(sessionOf(request).user);
      if (!result.ok) throw new ApiError('USER_DISABLED', 'This account is disabled');
      return result.me;
    },
  );
}
