// The admin module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { Database, Queryable } from '../../db/client';
import { listAuditEntries } from '../audit';
import { auditVisibleChannelIds } from '../channels';
import type { RealtimeBus } from '../realtime';
import {
  createScopeReader,
  type ServerCreationPolicy,
  type SessionHook,
  type SessionOf,
} from '../servers';
import { createSettingsRepo } from './adapters/settings-repo';
import { createTransactionRunner } from './adapters/transaction';
import { registerAdminRoutes } from './http/admin';
import { registerAuditRoutes } from './http/audit';

export interface AdminOptions {
  requireSession: SessionHook;
  sessionOf: SessionOf;
  /** Carries `sessionRevoked` and `serverDeleted` to the sockets they concern. */
  bus: RealtimeBus<Queryable>;
  now?: () => Date;
}

export interface Admin {
  registerRoutes(app: FastifyInstance): void;
  /** Who may create servers, read from the app settings on every call. */
  creationPolicy: ServerCreationPolicy;
}

/** Wires the app-administration and audit-reading routes. */
export function createAdmin(db: Database, options: AdminOptions): Admin {
  const audit = {
    scope: createScopeReader(db),
    listEntries: (query: Parameters<typeof listAuditEntries>[1]) => listAuditEntries(db, query),
    visibleChannelIds: auditVisibleChannelIds,
  };
  const admin = {
    inTransaction: createTransactionRunner(db, options.bus),
    now: options.now ?? (() => new Date()),
  };
  const session = { requireSession: options.requireSession, sessionOf: options.sessionOf };
  return {
    creationPolicy: { current: () => createSettingsRepo(db).readServerCreation() },
    registerRoutes: (app) => {
      registerAuditRoutes(app, { ...session, audit });
      registerAdminRoutes(app, { ...session, admin });
    },
  };
}
