// The one permission decision (docs/permissions.md#resolution-rule). Pure: it reads only
// the facts it is given and never touches a database or a clock.
import type { ErrorCode } from '@chatlab/contracts';
import { findAction, type ActionDefinition, type Cell, type GuardName } from './actions';

export type MemberRole = 'owner' | 'admin' | 'moderator' | 'member';
export type MembershipState = 'active' | 'left' | 'removed' | 'banned';
export type DenyCode = Extract<
  ErrorCode,
  | 'FORBIDDEN'
  | 'UNAUTHENTICATED'
  | 'USER_DISABLED'
  | 'NOT_FOUND'
  | 'SERVER_DISABLED'
  | 'BANNED'
  | 'INVITE_INVALID'
  | 'LAST_OWNER'
>;

export type Decision = { allowed: true } | { allowed: false; code: DenyCode };

export interface Subject {
  sessionState: 'none' | 'active' | 'expired' | 'revoked';
  userStatus: 'active' | 'disabled';
  isAppAdmin: boolean;
}

export interface ServerFacts {
  deleted: boolean;
  status: 'active' | 'disabled';
  visibility: 'public' | 'invite_only';
}

export interface MembershipFacts {
  role: MemberRole;
  state: MembershipState;
}

export interface ChannelFacts {
  deleted: boolean;
  visibility: 'public' | 'private';
  callerIsMember: boolean;
}

/** Facts the guards read. A missing fact makes its guard fail closed. */
export interface GuardFacts {
  targetRole?: MemberRole;
  newRole?: MemberRole;
  callerIsAuthor?: boolean;
  callerIsUploader?: boolean;
  callerIsCreator?: boolean;
  targetIsActiveMember?: boolean;
  activeOwnerCount?: number;
  targetIsCaller?: boolean;
  creationPolicy?: 'everyone' | 'app_admins';
  inviteUsable?: boolean;
}

/** A missing `server`, `membership` or `channel` means the row does not exist. */
export interface Facts {
  server?: ServerFacts;
  membership?: MembershipFacts;
  channel?: ChannelFacts;
  guards?: GuardFacts;
}

const ALLOW: Decision = { allowed: true };
const deny = (code: DenyCode): Decision => ({ allowed: false, code });

const ROLE_RANK: Record<MemberRole, number> = { owner: 4, admin: 3, moderator: 2, member: 1 };
const CHANNEL_MEMBER_PREFIX = 'channelMember.';

interface GuardInput {
  actionId: string;
  subject: Subject;
  facts: Facts;
}

type Guard = (input: GuardInput) => DenyCode | undefined;

const requireThat = (holds: boolean, code: DenyCode): DenyCode | undefined =>
  holds ? undefined : code;

function rankHolds({ actionId, facts }: GuardInput): boolean {
  const callerRole = facts.membership?.role;
  const { targetRole, newRole, targetIsCaller } = facts.guards ?? {};
  if (!callerRole || !targetRole || targetIsCaller !== false) return false;
  const callerRank = ROLE_RANK[callerRole];
  if (callerRole !== 'owner' && callerRank <= ROLE_RANK[targetRole]) return false;
  if (actionId !== 'member.updateRole') return true;
  if (!newRole) return false;
  return ROLE_RANK[newRole] < callerRank || (callerRole === 'owner' && newRole === 'owner');
}

function joinableCode({ facts }: GuardInput): DenyCode | undefined {
  const { server, membership } = facts;
  const isJoinable =
    server !== undefined &&
    !server.deleted &&
    server.status === 'active' &&
    server.visibility === 'public';
  if (!isJoinable) return 'NOT_FOUND';
  return membership?.state === 'banned' ? 'BANNED' : undefined;
}

function inviteUsableCode({ facts }: GuardInput): DenyCode | undefined {
  if (facts.guards?.inviteUsable !== true) return 'INVITE_INVALID';
  return facts.membership?.state === 'banned' ? 'BANNED' : undefined;
}

function creationCode({ subject, facts }: GuardInput): DenyCode | undefined {
  const policy = facts.guards?.creationPolicy;
  return requireThat(
    policy === 'everyone' || (policy === 'app_admins' && subject.isAppAdmin),
    'FORBIDDEN',
  );
}

const flag =
  (read: (guards: GuardFacts) => boolean | undefined, code: DenyCode): Guard =>
  ({ facts }) =>
    requireThat(read(facts.guards ?? {}) === true, code);

const GUARDS: Record<GuardName, Guard> = {
  creation: creationCode,
  joinable: joinableCode,
  inviteUsable: inviteUsableCode,
  lastOwner: ({ facts }) => requireThat((facts.guards?.activeOwnerCount ?? 0) > 1, 'LAST_OWNER'),
  rank: (input) => requireThat(rankHolds(input), 'FORBIDDEN'),
  creator: flag((guards) => guards.callerIsCreator, 'FORBIDDEN'),
  activeMember: flag((guards) => guards.targetIsActiveMember, 'NOT_FOUND'),
  author: flag((guards) => guards.callerIsAuthor, 'FORBIDDEN'),
  uploader: flag((guards) => guards.callerIsUploader, 'FORBIDDEN'),
  notSelf: ({ facts }) => requireThat(facts.guards?.targetIsCaller === false, 'FORBIDDEN'),
};

/** Applies a cell: allowed, denied with `FORBIDDEN`, or decided by its guard. */
function applyCell(cell: Cell, input: GuardInput): Decision {
  if (cell === 'yes') return ALLOW;
  if (cell === 'deny') return deny('FORBIDDEN');
  const code = GUARDS[cell](input);
  return code ? deny(code) : ALLOW;
}

function sessionDenial(subject: Subject): Decision | undefined {
  if (subject.sessionState !== 'active') return deny('UNAUTHENTICATED');
  if (subject.userStatus === 'disabled') return deny('USER_DISABLED');
  return undefined;
}

/** Steps 7 and 8: the server, the caller's Membership and, for channels, the channel. */
function scopeDenial(definition: ActionDefinition, facts: Facts): Decision | undefined {
  const { server, membership, channel } = facts;
  const isChannelMissing = definition.class === 'channel' && (!channel || channel.deleted);
  if (!server || server.deleted || isChannelMissing) return deny('NOT_FOUND');
  if (membership?.state !== 'active') return deny('NOT_FOUND');
  if (server.status === 'disabled') return deny('SERVER_DISABLED');
  if (definition.class !== 'channel' || !channel) return undefined;
  if (channel.visibility === 'private' && !channel.callerIsMember) return deny('NOT_FOUND');
  const isMemberAction = definition.id.startsWith(CHANNEL_MEMBER_PREFIX);
  return isMemberAction && channel.visibility === 'public' ? deny('FORBIDDEN') : undefined;
}

function authorizeScoped(input: GuardInput, definition: ActionDefinition): Decision {
  const blocked = scopeDenial(definition, input.facts);
  if (blocked) return blocked;
  const role = input.facts.membership?.role ?? 'member';
  return applyCell(definition.cells[role], input);
}

/** Decides whether the subject may run the action, following the resolution rule in order. */
export function authorize(subject: Subject, actionId: string, facts: Facts): Decision {
  const definition = findAction(actionId);
  if (!definition) return deny('FORBIDDEN');
  if (definition.class === 'public') return ALLOW;
  const unauthenticated = sessionDenial(subject);
  if (unauthenticated) return unauthenticated;
  const input = { actionId, subject, facts };
  switch (definition.class) {
    case 'app':
      return subject.isAppAdmin ? applyCell(definition.cells.appAdmin, input) : deny('FORBIDDEN');
    case 'self':
      return applyCell(definition.cells.nonMember, input);
    default:
      return authorizeScoped(input, definition);
  }
}
