import type { MemberRole } from '@chatlab/contracts';

/** Owners and admins change server settings and create channels. */
export function canManageServer(role: MemberRole): boolean {
  return role === 'owner' || role === 'admin';
}

/** Owners, admins and moderators may create invites. */
export function canInvite(role: MemberRole): boolean {
  return canManageServer(role) || role === 'moderator';
}
