// The identity module's public surface. Other modules may import only this file.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Database, Queryable } from '../../db/client';
import type { RealtimeBus } from '../realtime';
import { createTransactionRunner } from './adapters/transaction';
import { sessionTokens } from './adapters/session-tokens';
import type { AppAdminConfig } from './domain/app-admin';
import type { OidcClient, SessionPolicy } from './domain/ports';
import { isSessionUsable } from './domain/use-cases/check-session';
import { signInUser, type SignInInput, type SignInResult } from './domain/use-cases/sign-in-user';
import { createSessionCleanupRepo } from './adapters/session-cleanup-repo';
import {
  cleanUpSessions,
  type CleanUpSessionsDependencies,
} from './domain/use-cases/clean-up-sessions';
import { createLoginAttemptRepo } from './adapters/login-attempt-repo';
import { registerAuthRoutes } from './http/auth';
import { registerLogoutRoute } from './http/logout';
import { registerMeRoute } from './http/me';
import { readSessionCookie, setSessionCookie } from './http/session-cookie';
import { createSessionHook, sessionOf, type RequireSession } from './http/session-hook';

export type { AppAdminConfig } from './domain/app-admin';
export {
  findUser,
  listUsers,
  revokeAllSessionsOf,
  setUserStatus,
  type UserAdminRow,
  type UserListKey,
} from './adapters/user-admin';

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
  /** Carries `sessionRevoked` to the sockets of a signed-out session. */
  bus: RealtimeBus<Queryable>;
  now?: () => Date;
  idleTimeoutMs?: number;
  absoluteTimeoutMs?: number;
}

export interface Identity {
  signInUser(input: SignInInput): Promise<SignInResult>;
  registerRoutes(app: FastifyInstance): void;
  /** Route preHandler that answers UNAUTHENTICATED unless the cookie names a usable session. */
  requireSession: RequireSession;
  /** False once the session is ended or timed out; a timed-out one is ended as 'expired'. */
  isSessionUsable: (sessionId: string) => Promise<boolean>;
  /** The session-cleanup job: ends timed-out sessions, deletes old ended ones and stale login attempts. */
  cleanUpSessions: () => Promise<void>;
  /** The session `requireSession` attached to the request. */
  sessionOf: typeof sessionOf;
  /** The session cookie value sent with the request, if any. */
  currentToken(request: FastifyRequest): string | undefined;
  /** Puts a new session token into the response cookie. */
  setSessionCookie(reply: FastifyReply, token: string): void;
}

function sessionPolicyOf(options: IdentityOptions): SessionPolicy {
  return {
    now: options.now ?? (() => new Date()),
    timeouts: {
      idleMs: options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
      absoluteMs: options.absoluteTimeoutMs ?? DEFAULT_ABSOLUTE_TIMEOUT_MS,
    },
  };
}

function cleanupDependencies(db: Database, policy: SessionPolicy): CleanUpSessionsDependencies {
  return { cleanup: createSessionCleanupRepo(db), now: () => policy.now() };
}

/** Wires the identity use cases to the database and the HTTP routes. */
export function createIdentity(db: Database, options: IdentityOptions): Identity {
  const inTransaction = createTransactionRunner(db, options.bus);
  const policy = sessionPolicyOf(options);
  const tokens = sessionTokens;
  const attempts = createLoginAttemptRepo(db);
  const requireSession = createSessionHook({ inTransaction, tokens, policy });
  return {
    requireSession,
    sessionOf,
    cleanUpSessions: () => cleanUpSessions(cleanupDependencies(db, policy)),
    isSessionUsable: (sessionId) =>
      isSessionUsable({ inTransaction, now: () => policy.now() }, sessionId),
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
