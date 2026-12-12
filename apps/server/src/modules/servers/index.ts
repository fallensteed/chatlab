// The servers module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { Database } from '../../db/client';
import { createUserRateLimiter } from '../../http/user-rate-limit';
import { createTransactionRunner } from './adapters/transaction';
import type {
  MembershipEndedHook,
  ServerCreationPolicy,
  ServersDependencies,
} from './domain/ports';
import { registerServerRoutes, type ServerRouteDependencies } from './http/servers';

export { ACTIONS, findAction, type ActionClass, type ActionDefinition } from './domain/actions';
export {
  authorize,
  type ChannelFacts,
  type Decision,
  type DenyCode,
  type Facts,
  type GuardFacts,
  type MemberRole,
  type MembershipFacts,
  type MembershipState,
  type ServerFacts,
  type Subject,
} from './domain/authorize';

/**
 * Exported so other modules' schemas can declare foreign keys to servers. Reading or
 * writing this table from another module breaks architecture rule 5; call servers instead.
 */
export { server } from './adapters/schema';

export { loadServerScope, type ServerScope } from './domain/scope';
export type { MembershipEndedHook, ServerCreationPolicy } from './domain/ports';

export interface ServersOptions extends Pick<
  ServerRouteDependencies,
  'requireSession' | 'sessionOf'
> {
  creationPolicy: ServerCreationPolicy;
  /** Required: a Membership must never end without channels dropping the user's private access. */
  membershipEndedHook: MembershipEndedHook;
  inviteAcceptRateLimitPerMinute: number;
  now?: () => Date;
}

export interface Servers {
  registerRoutes(app: FastifyInstance): void;
}

/** Checked at run time too: a JavaScript caller or a bad cast must still fail at construction. */
function requireHook(hook: MembershipEndedHook | undefined): void {
  if (hook === undefined) throw new Error('createServers requires a membershipEndedHook');
}

/** Wires the servers use cases to the database and registers their routes. */
export function createServers(db: Database, options: ServersOptions): Servers {
  requireHook(options.membershipEndedHook);
  const now = options.now ?? (() => new Date());
  const deps: ServersDependencies = {
    inTransaction: createTransactionRunner(db),
    creationPolicy: options.creationPolicy,
    membershipEndedHook: options.membershipEndedHook,
    randomBytes,
    now,
  };
  const inviteAcceptLimiter = createUserRateLimiter({
    limitPerMinute: options.inviteAcceptRateLimitPerMinute,
    now,
  });
  return {
    registerRoutes: (app) => {
      registerServerRoutes(app, {
        servers: deps,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
        inviteAcceptLimiter,
      });
    },
  };
}
