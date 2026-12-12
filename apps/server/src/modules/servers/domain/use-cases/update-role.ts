import type { MemberRole, MemberUpdateRoleResponse } from '@chatlab/contracts';
import { ServerRuleError } from '../errors';
import { nextMembershipState } from '../membership';
import type { Caller, ServersDependencies } from '../ports';
import { auditOf, present } from '../scope';
import { authorizeAgainstTarget } from './remove';

/** Changes an active member's role under the rank guard; sessions stay valid (`member.updateRole`). */
export function updateMemberRole(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  targetUserId: string,
  newRole: MemberRole,
): Promise<MemberUpdateRoleResponse> {
  return deps.inTransaction(async (tx) => {
    const target = await authorizeAgainstTarget(tx, caller, {
      serverId,
      targetUserId,
      actionId: 'member.updateRole',
      newRole,
    });
    if (nextMembershipState(target.state, 'updateRole') === null) {
      throw new ServerRuleError('NOT_FOUND', 'Member not found');
    }
    const now = deps.now();
    await tx.servers.setRole(serverId, targetUserId, newRole, now);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'member.updateRole',
        targetType: 'membership',
        targetId: target.id,
        before: { role: target.role },
        after: { role: newRole },
      }),
    );
    await tx.publish({
      scope: 'server',
      type: 'memberRoleChanged',
      serverId,
      userId: targetUserId,
    });
    return present(await tx.servers.findActiveMember(serverId, targetUserId));
  });
}
