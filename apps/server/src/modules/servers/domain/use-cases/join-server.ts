import type { ServerJoinResponse } from '@chatlab/contracts';
import type { Caller, ServersDependencies } from '../ports';
import { auditOf, loadServerScope, requireAllowed } from '../scope';

/** Joins a public server as 'member', or returns the existing active membership (`server.join`). */
export function joinServer(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
): Promise<ServerJoinResponse> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'server.join', scope.facts);
    const memberView = (role: ServerJoinResponse['role']): ServerJoinResponse => ({
      userId: caller.userId,
      displayName: caller.displayName,
      role,
    });
    if (scope.membership?.state === 'active') return memberView(scope.membership.role);
    const membership = await tx.servers.activateMember(serverId, caller.userId, now);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'member.join',
        targetType: 'membership',
        targetId: membership.id,
        after: { userId: caller.userId, role: membership.role },
      }),
    );
    await tx.publish({ scope: 'server', type: 'memberJoined', serverId, userId: caller.userId });
    return memberView(membership.role);
  });
}
