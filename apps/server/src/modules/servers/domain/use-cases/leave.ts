import type { Caller, ServersDependencies } from '../ports';
import { loadServerScope, present, requireAllowed } from '../scope';
import { endMembership } from './end-membership';

/** The caller leaves a server; the only owner cannot (`member.leave`). */
export function leaveServer(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
): Promise<void> {
  return deps.inTransaction(async (tx) => {
    const activeOwnerCount = await tx.servers.countActiveOwners(serverId);
    const scope = await loadServerScope(tx.servers, serverId, caller.userId, { activeOwnerCount });
    requireAllowed(caller, 'member.leave', scope.facts);
    await endMembership(deps, tx, caller, {
      serverId,
      target: present(scope.membership),
      trigger: 'leave',
    });
  });
}
