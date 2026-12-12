// The admin module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client';
import { listAuditEntries } from '../audit';
import { auditVisibleChannelIds } from '../channels';
import { createScopeReader, type SessionHook, type SessionOf } from '../servers';
import { registerAuditRoutes } from './http/audit';

export interface AdminOptions {
  requireSession: SessionHook;
  sessionOf: SessionOf;
}

export interface Admin {
  registerRoutes(app: FastifyInstance): void;
}

/** Wires the app-administration and audit-reading routes. */
export function createAdmin(db: Database, options: AdminOptions): Admin {
  const audit = {
    scope: createScopeReader(db),
    listEntries: (query: Parameters<typeof listAuditEntries>[1]) => listAuditEntries(db, query),
    visibleChannelIds: auditVisibleChannelIds,
  };
  return {
    registerRoutes: (app) => {
      registerAuditRoutes(app, { ...options, audit });
    },
  };
}
