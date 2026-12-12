import { ServerRuleError } from './errors';

export interface InviteFacts {
  state: 'active' | 'exhausted' | 'expired' | 'revoked';
  uses: number;
  maxUses: number | null;
  expiresAt: Date;
}

export type AcceptOutcome = 'join' | 'joinAndExhaust' | 'alreadyMember' | 'expired' | 'unusable';

const MIN_EXPIRY_HOURS = 1;
const MAX_EXPIRY_HOURS = 720;
const HOUR_MS = 3_600_000;

/** What accepting an invite does (docs/workflows.md#invite-module-servers). */
export function decideAccept(
  invite: InviteFacts,
  isActiveMember: boolean,
  now: Date,
): AcceptOutcome {
  if (invite.state !== 'active') return 'unusable';
  if (now >= invite.expiresAt) return 'expired';
  if (isActiveMember) return 'alreadyMember';
  const isLastUse = invite.maxUses !== null && invite.uses + 1 >= invite.maxUses;
  return isLastUse ? 'joinAndExhaust' : 'join';
}

/** The moment an invite created now with this lifetime expires; the lifetime is 1..720 hours. */
export function expiryFor(now: Date, hours: number): Date {
  if (!Number.isInteger(hours) || hours < MIN_EXPIRY_HOURS || hours > MAX_EXPIRY_HOURS) {
    throw new ServerRuleError('VALIDATION_FAILED', 'Invite lifetime must be 1 to 720 hours');
  }
  return new Date(now.getTime() + hours * HOUR_MS);
}
