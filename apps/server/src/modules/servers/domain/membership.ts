import type { MembershipState } from './authorize';

export type MembershipTrigger = 'join' | 'updateRole' | 'leave' | 'remove' | 'ban' | 'unban';

type From = MembershipState | null;

/** docs/workflows.md#membership-module-servers: the target state per trigger and source state. */
const TRANSITIONS: Record<
  MembershipTrigger,
  Partial<Record<MembershipState | 'none', MembershipState>>
> = {
  join: { none: 'active', left: 'active', removed: 'active' },
  updateRole: { active: 'active' },
  leave: { active: 'left' },
  remove: { active: 'removed' },
  ban: { active: 'banned', left: 'banned', removed: 'banned' },
  unban: { banned: 'removed' },
};

/** The state a Membership moves to, or null when the trigger is refused from `from`. */
export function nextMembershipState(
  from: From,
  trigger: MembershipTrigger,
): MembershipState | null {
  return TRANSITIONS[trigger][from ?? 'none'] ?? null;
}
