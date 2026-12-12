// The servers module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { Database, Queryable } from '../../db/client';
import type { RealtimeBus } from '../realtime';
import { createUserRateLimiter } from '../../http/user-rate-limit';
import { createServerRepo } from './adapters/server-repo';
import { createTransactionRunner } from './adapters/transaction';
import type {
  MemberListRow,
  MembershipEndedHook,
  ScopeReader,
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

export {
  auditOf,
  toServerView,
  loadServerScope,
  present,
  requireAllowed,
  subjectOf,
  type ServerScope,
} from './domain/scope';
export {
  createServerAdmin,
  type ServerAdmin,
  type ServerAdminKey,
  type ServerAdminRow,
} from './adapters/server-admin';
export { ServerRuleError } from './domain/errors';
export { decodeCursor, toPage, type Page } from './domain/paging';
export type {
  AuditWrite,
  Caller,
  MemberListRow,
  MembershipEndedHook,
  ScopeReader,
  ServerCreationPolicy,
} from './domain/ports';
export type { SessionHook, SessionOf } from './http/servers';

/** The read-only view of servers and Memberships that channels need for permission facts. */
export function createScopeReader(handle: Queryable): ScopeReader {
  const repo = createServerRepo(handle);
  return {
    findServer: (serverId) => repo.findServer(serverId),
    findMembership: (serverId, userId) => repo.findMembership(serverId, userId),
  };
}

export interface ServersOptions extends Pick<
  ServerRouteDependencies,
  'requireSession' | 'sessionOf'
> {
  creationPolicy: ServerCreationPolicy;
  /** Carries the server-scope events of ADR-019 item 4. */
  bus: RealtimeBus<Queryable>;
  /** Required: a Membership must never end without channels dropping the user's private access. */
  membershipEndedHook: MembershipEndedHook;
  inviteAcceptRateLimitPerMinute: number;
  now?: () => Date;
}

export interface Servers {
  registerRoutes(app: FastifyInstance): void;
}

/** The active member of a server as members lists show them; used to build `memberJoined`. */
export function createMemberReader(handle: Queryable): {
  findActiveMember(serverId: string, userId: string): Promise<MemberListRow | null>;
} {
  const repo = createServerRepo(handle);
  return { findActiveMember: (serverId, userId) => repo.findActiveMember(serverId, userId) };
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
    inTransaction: createTransactionRunner(db, options.bus),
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
