import { auditListResponseSchema, idSchema, pageRequestSchema } from '@chatlab/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { answering, callerOf } from '../../../http/use-case-routes';
import type { SessionHook, SessionOf } from '../../servers';
import { listAppAudit, listServerAudit, type AuditListDependencies } from '../domain/audit';

const serverParams = z.object({ serverId: idSchema });

export interface AuditRouteDependencies {
  audit: AuditListDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
}

/** Registers `audit.listServer` and `app.audit.list`. */
export function registerAuditRoutes(app: FastifyInstance, deps: AuditRouteDependencies): void {
  const options = (action: string) => ({
    config: { action },
    preHandler: deps.requireSession,
  });
  app.get('/api/servers/:serverId/audit', options('audit.listServer'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const page = pageRequestSchema.parse(request.query);
      const caller = callerOf(request, deps.sessionOf);
      return auditListResponseSchema.parse(
        await listServerAudit(deps.audit, caller, serverId, page),
      );
    }),
  );
  app.get('/api/admin/audit', options('app.audit.list'), (request) =>
    answering(async () => {
      const page = pageRequestSchema.parse(request.query);
      const caller = callerOf(request, deps.sessionOf);
      return auditListResponseSchema.parse(await listAppAudit(deps.audit, caller, page));
    }),
  );
}
