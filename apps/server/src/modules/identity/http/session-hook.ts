import type { FastifyRequest } from 'fastify';
import { ApiError } from '../../../http/errors';
import type { StoredSession } from '../domain/ports';
import {
  resolveSession,
  type ResolvedSession,
  type ResolveSessionDependencies,
} from '../domain/use-cases/resolve-session';
import { readSessionCookie } from './session-cookie';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the session hook on routes that require sign-in. */
    session?: StoredSession;
  }
}

const NO_SESSION: ResolvedSession = { ok: false };

/** Route preHandler: answers UNAUTHENTICATED unless the cookie names a usable session. */
export function createSessionHook(deps: ResolveSessionDependencies) {
  return async (request: FastifyRequest): Promise<void> => {
    const token = readSessionCookie(request);
    const resolved: ResolvedSession =
      token === undefined ? NO_SESSION : await resolveSession(deps, token);
    if (!resolved.ok && resolved.reason === 'user_disabled') {
      throw new ApiError('USER_DISABLED', 'This account is disabled');
    }
    if (!resolved.ok) throw new ApiError('UNAUTHENTICATED', 'Sign in required');
    request.session = resolved.session;
  };
}

export type RequireSession = ReturnType<typeof createSessionHook>;

/** The session the hook attached; absent only if a route forgot to use the hook. */
export function sessionOf(request: FastifyRequest): StoredSession {
  if (!request.session) throw new ApiError('UNAUTHENTICATED', 'Sign in required');
  return request.session;
}
