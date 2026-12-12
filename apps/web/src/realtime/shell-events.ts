import type { RealtimeEvent } from '@chatlab/contracts';

/** What the shell is showing, so an event can be judged against it. */
export type ShellContext = Readonly<{
  userId: string;
  serverId: string;
  channelId: string | undefined;
}>;

export type ShellReaction = 'ignore' | 'refresh' | 'leave';

const REFRESHING_TYPES: ReadonlySet<string> = new Set([
  'ready',
  'messageCreated',
  'readStateUpdated',
  'serverUpdated',
  'channelCreated',
  'channelUpdated',
  'channelOrderChanged',
  'channelMemberAdded',
  'memberRoleChanged',
]);

/** True when the event takes the signed-in user out of what the shell has open. */
function isAccessLost(event: RealtimeEvent, context: ShellContext): boolean {
  switch (event.type) {
    case 'serverDeleted':
      return event.serverId === context.serverId;
    case 'channelDeleted':
      return event.payload.channelId === context.channelId;
    case 'memberRemoved':
    case 'memberBanned':
      return event.serverId === context.serverId && event.payload.userId === context.userId;
    case 'channelMemberRemoved':
      return (
        event.payload.channelId === context.channelId && event.payload.userId === context.userId
      );
    default:
      return false;
  }
}

/** Decides whether an event means "refetch the lists", "go home" or nothing. */
export function reactionTo(event: RealtimeEvent, context: ShellContext): ShellReaction {
  if (isAccessLost(event, context)) return 'leave';
  const isOtherServerEvent = event.scope === 'server' && event.serverId !== context.serverId;
  if (isOtherServerEvent) return 'ignore';
  return REFRESHING_TYPES.has(event.type) || event.scope === 'server' ? 'refresh' : 'ignore';
}

const MEMBER_TYPES: ReadonlySet<string> = new Set([
  'memberJoined',
  'memberLeft',
  'memberRemoved',
  'memberBanned',
  'memberRoleChanged',
]);

/** True for events that change who is in a server or who is banned. */
export function isMemberEvent(event: RealtimeEvent, context: ShellContext): boolean {
  return MEMBER_TYPES.has(event.type) && event.serverId === context.serverId;
}
