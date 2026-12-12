import type { MemberRole } from '@chatlab/contracts';

const RANK: Readonly<Record<MemberRole, number>> = { owner: 4, admin: 3, moderator: 2, member: 1 };
const ROLES_BY_RANK: readonly MemberRole[] = ['owner', 'admin', 'moderator', 'member'];

/** Mirrors the server's `rank` guard: owners act on anyone else, others only on lower roles. */
export function canActOn(callerRole: MemberRole, targetRole: MemberRole): boolean {
  return callerRole === 'owner' || RANK[callerRole] > RANK[targetRole];
}

/** The roles the caller may grant: every role for an owner, only lower roles for anyone else. */
export function assignableRoles(callerRole: MemberRole): readonly MemberRole[] {
  return ROLES_BY_RANK.filter((role) => canActOn(callerRole, role));
}
