import { ServerRuleError } from '../errors';
import { nextMembershipState } from '../membership';
import type { Caller, MembershipRecord, ServersDependencies, ServersTransaction } from '../ports';
import { auditOf } from '../scope';

const EVENT_OF = { leave: 'memberLeft', remove: 'memberRemoved', ban: 'memberBanned' } as const;

export type EndTrigger = 'leave' | 'remove' | 'ban';

export interface EndRequest {
  serverId: string;
  target: MembershipRecord;
  trigger: EndTrigger;
  /** Only a ban carries a reason. */
  banReason?: string | undefined;
}

const AUDIT_OF: Record<EndTrigger, (request: EndRequest) => { before: unknown; after?: unknown }> =
  {
    leave: ({ target }) => ({ before: { role: target.role } }),
    remove: ({ target }) => ({ before: { role: target.role } }),
    ban: ({ target, banReason }) => ({
      before: { state: target.state },
      after: { reason: banReason ?? null },
    }),
  };

/**
 * The step leave, remove and ban share: moves the Membership, tells the hook inside the
 * same transaction when it was 'active', and writes the audit entry. A throwing hook rolls
 * all of it back.
 */
export async function endMembership(
  deps: ServersDependencies,
  tx: ServersTransaction,
  caller: Caller,
  request: EndRequest,
): Promise<void> {
  const { serverId, target, trigger } = request;
  const state = nextMembershipState(target.state, trigger);
  if (state === null) throw new ServerRuleError('NOT_FOUND', 'Membership not found');
  const now = deps.now();
  const banReason = trigger === 'ban' ? (request.banReason ?? null) : null;
  await tx.servers.endMembership(serverId, target.userId, { state, banReason, now });
  if (target.state === 'active') {
    await deps.membershipEndedHook.membershipEnded(tx.handle, serverId, target.userId);
  }
  await tx.recordAudit(
    auditOf(caller, now, {
      serverId,
      action: `member.${trigger}`,
      targetType: 'membership',
      targetId: target.id,
      ...AUDIT_OF[trigger](request),
    }),
  );
  await tx.publish({
    scope: 'server',
    type: EVENT_OF[trigger],
    serverId,
    userId: target.userId,
  });
}
