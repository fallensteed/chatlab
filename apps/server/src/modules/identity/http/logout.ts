import type { FastifyInstance } from 'fastify';
import type { SignOutDependencies } from '../domain/use-cases/sign-out';
import { signOut } from '../domain/use-cases/sign-out';
import { clearSessionCookie } from './session-cookie';
import { sessionOf, type RequireSession } from './session-hook';

const NO_CONTENT = 204;

/** `POST /api/auth/logout`: ends the caller's session and clears the cookie. */
export function registerLogoutRoute(
  app: FastifyInstance,
  requireSession: RequireSession,
  deps: SignOutDependencies,
): void {
  app.post(
    '/api/auth/logout',
    { config: { action: 'session.revoke' }, preHandler: requireSession },
    async (request, reply) => {
      const session = sessionOf(request);
      await signOut(deps, {
        sessionId: session.id,
        userId: session.user.id,
        requestId: request.id,
        sourceAddress: request.ip,
      });
      clearSessionCookie(reply);
      return reply.status(NO_CONTENT).send();
    },
  );
}
