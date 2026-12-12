import type {
  ServerCreateRequest,
  ServerCreateResponse,
  ServerReadResponse,
  ServerUpdateRequest,
  ServerUpdateResponse,
} from '@chatlab/contracts';
import type { Caller, ServerRecord, ServersDependencies } from '../ports';
import { auditOf, loadServerScope, present, requireAllowed, toServerView } from '../scope';

/** Creates a server and makes the caller its owner (`server.create`). */
export async function createServer(
  deps: ServersDependencies,
  caller: Caller,
  request: ServerCreateRequest,
): Promise<ServerCreateResponse> {
  const creationPolicy = await deps.creationPolicy.current();
  requireAllowed(caller, 'server.create', { guards: { creationPolicy } });
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const server = await tx.servers.insertServer({ ...request, createdBy: caller.userId, now });
    await tx.servers.insertOwner(server.id, caller.userId, now);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId: server.id,
        action: 'server.create',
        targetType: 'server',
        targetId: server.id,
        after: request,
      }),
    );
    return { ...toServerView(server), myRole: 'owner' };
  });
}

/** Reads one server the caller belongs to (`server.read`). */
export function readServer(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
): Promise<ServerReadResponse> {
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'server.read', scope.facts);
    return { ...toServerView(present(scope.server)), myRole: present(scope.membership).role };
  });
}

function changedFields(
  server: ServerRecord,
  request: ServerUpdateRequest,
): { before: ServerUpdateRequest; after: ServerUpdateRequest } {
  const before: ServerUpdateRequest = {};
  const after: ServerUpdateRequest = {};
  if (request.name !== undefined && request.name !== server.name) {
    before.name = server.name;
    after.name = request.name;
  }
  if (request.visibility !== undefined && request.visibility !== server.visibility) {
    before.visibility = server.visibility;
    after.visibility = request.visibility;
  }
  return { before, after };
}

/** Renames a server or changes its visibility; the audit entry holds the changed fields only. */
export function updateServer(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  request: ServerUpdateRequest,
): Promise<ServerUpdateResponse> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'server.update', scope.facts);
    const { before, after } = changedFields(present(scope.server), request);
    const updated = await tx.servers.update(serverId, request, now);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'server.update',
        targetType: 'server',
        targetId: serverId,
        before,
        after,
      }),
    );
    await tx.publish({ scope: 'server', type: 'serverUpdated', serverId });
    return toServerView(updated);
  });
}

/** Soft-deletes a server; afterwards every route answers NOT_FOUND (`server.delete`). */
export function deleteServer(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
): Promise<void> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'server.delete', scope.facts);
    await tx.servers.softDelete(serverId, now);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'server.delete',
        targetType: 'server',
        targetId: serverId,
        before: { name: present(scope.server).name },
      }),
    );
    await tx.publish({ scope: 'server', type: 'serverDeleted', serverId });
  });
}
