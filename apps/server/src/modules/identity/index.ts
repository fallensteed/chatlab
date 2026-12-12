// The identity module's public surface. Other modules may import only this file.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Database } from '../../db/client';
import { createTransactionRunner } from './adapters/transaction';
import { sessionTokens } from './adapters/session-tokens';
import type { AppAdminConfig } from './domain/app-admin';
import type { OidcClient, SessionPolicy } from './domain/ports';
import { signInUser, type SignInInput, type SignInResult } from './domain/use-cases/sign-in-user';
import { createLoginAttemptRepo } from './adapters/login-attempt-repo';
import { registerAuthRoutes } from './http/auth';
import { registerLogoutRoute } from './http/logout';
import { registerMeRoute } from './http/me';
import { readSessionCookie, setSessionCookie } from './http/session-cookie';
import { createSessionHook, sessionOf, type RequireSession } from './http/session-hook';

export type { AppAdminConfig } from './domain/app-admin';

/**
 * Exported so other modules' schemas can declare foreign keys to users. Reading or
 * writing this table from another module breaks architecture rule 5; call identity instead.
 */
export { appUser } from './adapters/schema';

const HOUR_MS = 3_600_000;
const DEFAULT_IDLE_TIMEOUT_MS = 12 * HOUR_MS;
const DEFAULT_ABSOLUTE_TIMEOUT_MS = 7 * 24 * HOUR_MS;

export interface IdentityOptions {
  appAdmin: AppAdminConfig;
  oidc: OidcClient;
  now?: () => Date;
  idleTimeoutMs?: number;
  absoluteTimeoutMs?: number;
}

export interface Identity {
  signInUser(input: SignInInput): Promise<SignInResult>;
  registerRoutes(app: FastifyInstance): void;
  /** Route preHandler that answers UNAUTHENTICATED unless the cookie names a usable session. */
  requireSession: RequireSession;
  /** The session `requireSession` attached to the request. */
  sessionOf: typeof sessionOf;
  /** The session cookie value sent with the request, if any. */
  currentToken(request: FastifyRequest): string | undefined;
  /** Puts a new session token into the response cookie. */
  setSessionCookie(reply: FastifyReply, token: string): void;
}

/** Wires the identity use cases to the database and the HTTP routes. */
export function createIdentity(db: Database, options: IdentityOptions): Identity {
  const inTransaction = createTransactionRunner(db);
  const policy: SessionPolicy = {
    now: options.now ?? (() => new Date()),
    timeouts: {
      idleMs: options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
      absoluteMs: options.absoluteTimeoutMs ?? DEFAULT_ABSOLUTE_TIMEOUT_MS,
    },
  };
  const tokens = sessionTokens;
  const attempts = createLoginAttemptRepo(db);
  const requireSession = createSessionHook({ inTransaction, tokens, policy });
  return {
    requireSession,
    sessionOf,
    signInUser: (input) =>
      signInUser({ inTransaction, tokens, policy, appAdmin: options.appAdmin }, input),
    currentToken: readSessionCookie,
    setSessionCookie: (reply, token) => {
      setSessionCookie(reply, token, policy.timeouts.absoluteMs);
    },
    registerRoutes(app) {
      registerAuthRoutes(app, {
        start: { attempts, oidc: options.oidc, tokens, policy },
        complete: {
          attempts,
          oidc: options.oidc,
          tokens,
          policy,
          inTransaction,
          appAdmin: options.appAdmin,
        },
      });
      registerMeRoute(app, requireSession);
      registerLogoutRoute(app, requireSession, { inTransaction, policy });
    },
  };
}
