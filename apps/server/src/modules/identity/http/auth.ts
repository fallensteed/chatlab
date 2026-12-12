import { authCallbackRequestSchema } from '@chatlab/contracts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { CompleteLoginDependencies } from '../domain/use-cases/complete-login';
import { completeLogin } from '../domain/use-cases/complete-login';
import type { StartLoginDependencies } from '../domain/use-cases/start-login';
import { LOGIN_ATTEMPT_LIFETIME_MS, startLogin } from '../domain/use-cases/start-login';
import { clearBindingCookie, readBindingCookie, setBindingCookie } from './binding-cookie';
import { readSessionCookie, setSessionCookie } from './session-cookie';

const FOUND = 302;
const SIGN_IN_FAILED_PATH = '/signin-failed';

export interface AuthRouteDependencies {
  start: StartLoginDependencies;
  complete: CompleteLoginDependencies;
}

const redirect = (reply: FastifyReply, location: string): FastifyReply =>
  reply.status(FOUND).header('location', location).send();

/** `GET /api/auth/login` and `GET /api/auth/callback`: the OIDC code flow with PKCE. */
export function registerAuthRoutes(app: FastifyInstance, deps: AuthRouteDependencies): void {
  app.get('/api/auth/login', { config: { action: 'auth.login' } }, async (request, reply) => {
    const { returnTo } = request.query as { returnTo?: unknown };
    const { issuerUrl, bindingToken } = await startLogin(deps.start, returnTo);
    setBindingCookie(reply, bindingToken, LOGIN_ATTEMPT_LIFETIME_MS);
    return redirect(reply, issuerUrl.href);
  });

  app.get('/api/auth/callback', { config: { action: 'auth.callback' } }, async (request, reply) => {
    const query = authCallbackRequestSchema.safeParse(request.query);
    const result = await completeLogin(deps.complete, {
      callbackQuery: query.success ? query.data : {},
      bindingToken: readBindingCookie(request),
      currentToken: readSessionCookie(request),
      requestId: request.id,
      sourceAddress: request.ip,
    });
    clearBindingCookie(reply);
    if (!result.ok) return redirect(reply, SIGN_IN_FAILED_PATH);
    setSessionCookie(reply, result.sessionToken, deps.complete.policy.timeouts.absoluteMs);
    return redirect(reply, result.returnPath);
  });
}
