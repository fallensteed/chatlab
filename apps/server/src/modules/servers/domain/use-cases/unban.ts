import { ServerRuleError } from '../errors';
import { nextMembershipState } from '../membership';
import type { Caller, ServersDependencies } from '../ports';
import { auditOf, loadServerScope, requireAllowed } from '../scope';

/** Lifts a ban: the Membership becomes 'removed', so the user may join again (`member.unban`). */
export function unbanMember(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  targetUserId: string,
): Promise<void> {
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'member.unban', scope.facts);
    const target = await tx.servers.findMembership(serverId, targetUserId);
    const state = target && nextMembershipState(target.state, 'unban');
    if (!target || state === null) throw new ServerRuleError('NOT_FOUND', 'Ban not found');
    const now = deps.now();
    await tx.servers.endMembership(serverId, targetUserId, { state, banReason: null, now });
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'member.unban',
        targetType: 'membership',
        targetId: target.id,
        before: { state: target.state },
        after: { state },
      }),
    );
  });
}
