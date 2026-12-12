// The servers module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client';
import { createTransactionRunner } from './adapters/transaction';
import type { ServerCreationPolicy, ServersDependencies } from './domain/ports';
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
export type { ServerCreationPolicy } from './domain/ports';

export interface ServersOptions extends Pick<
  ServerRouteDependencies,
  'requireSession' | 'sessionOf'
> {
  creationPolicy: ServerCreationPolicy;
  now?: () => Date;
}

export interface Servers {
  registerRoutes(app: FastifyInstance): void;
}

/** Wires the servers use cases to the database and registers their routes. */
export function createServers(db: Database, options: ServersOptions): Servers {
  const deps: ServersDependencies = {
    inTransaction: createTransactionRunner(db),
    creationPolicy: options.creationPolicy,
    now: options.now ?? (() => new Date()),
  };
  return {
    registerRoutes: (app) => {
      registerServerRoutes(app, {
        servers: deps,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
      });
    },
  };
}
