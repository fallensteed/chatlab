import type { MemberRole } from '../authorize';
import { ServerRuleError } from '../errors';
import type { Caller, MembershipRecord, ServersDependencies, ServersTransaction } from '../ports';
import { loadServerScope, requireAllowed } from '../scope';
import { endMembership } from './end-membership';

/** Loads the target's Membership and authorizes a rank-guarded action against it. */
export async function authorizeAgainstTarget(
  tx: ServersTransaction,
  caller: Caller,
  request: { serverId: string; targetUserId: string; actionId: string; newRole?: MemberRole },
): Promise<MembershipRecord> {
  const { serverId, targetUserId, actionId, newRole } = request;
  const target = await tx.servers.findMembership(serverId, targetUserId);
  const scope = await loadServerScope(tx.servers, serverId, caller.userId, {
    targetIsCaller: targetUserId === caller.userId,
    ...(newRole && { newRole }),
    ...(target && { targetRole: target.role }),
  });
  if (target === null) {
    // The rank guard cannot judge a missing target; callers who can see the members get NOT_FOUND.
    requireAllowed(caller, 'member.list', scope.facts);
    throw new ServerRuleError('NOT_FOUND', 'Member not found');
  }
  requireAllowed(caller, actionId, scope.facts);
  return target;
}

/** Removes an active member, who may rejoin a public server or accept an invite (`member.remove`). */
export function removeMember(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  targetUserId: string,
): Promise<void> {
  return deps.inTransaction(async (tx) => {
    const target = await authorizeAgainstTarget(tx, caller, {
      serverId,
      targetUserId,
      actionId: 'member.remove',
    });
    await endMembership(deps, tx, caller, { serverId, target, trigger: 'remove' });
  });
}
