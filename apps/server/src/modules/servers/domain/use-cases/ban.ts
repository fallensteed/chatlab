import type { Caller, ServersDependencies } from '../ports';
import { endMembership } from './end-membership';
import { authorizeAgainstTarget } from './remove';

/** Bans a member, or a former one, storing the reason (`member.ban`). */
export function banMember(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  targetUserId: string,
  reason?: string,
): Promise<void> {
  return deps.inTransaction(async (tx) => {
    const target = await authorizeAgainstTarget(tx, caller, {
      serverId,
      targetUserId,
      actionId: 'member.ban',
    });
    await endMembership(deps, tx, caller, { serverId, target, trigger: 'ban', banReason: reason });
  });
}
