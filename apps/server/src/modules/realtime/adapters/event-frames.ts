import type { ErrorCode, MessageView, RealtimeEvent } from '@chatlab/contracts';

const EVENT_VERSION = 1;
const HEARTBEAT_SECONDS = 30;
const NO_SCOPE = { serverId: null, channelId: null, seq: null } as const;

/** Identity of one delivered event: a fresh id and the moment it is stamped. */
export interface Stamp {
  id: string;
  at: string;
}

const connectionBase = (stamp: Stamp) =>
  ({ version: EVENT_VERSION, ...stamp, scope: 'connection', ...NO_SCOPE }) as const;

/** First frame of every socket. */
export function readyFrame(stamp: Stamp, userId: string): RealtimeEvent {
  return {
    ...connectionBase(stamp),
    type: 'ready',
    payload: { userId, heartbeatSeconds: HEARTBEAT_SECONDS },
  };
}

/** Confirms a subscription once any replay is sent. */
export function subscribedFrame(stamp: Stamp, channelId: string, lastSeq: number): RealtimeEvent {
  return { ...connectionBase(stamp), type: 'subscribed', payload: { channelId, lastSeq } };
}

/** Refuses a subscription; the same frame for a missing, deleted and hidden channel. */
export function subscribeDeniedFrame(
  stamp: Stamp,
  channelId: string,
  code: 'NOT_FOUND' | 'FORBIDDEN',
): RealtimeEvent {
  return { ...connectionBase(stamp), type: 'subscribeDenied', payload: { channelId, code } };
}

/** Tells the client to reload history instead of replaying. */
export function resyncRequiredFrame(
  stamp: Stamp,
  channelId: string,
  reason: 'retention' | 'tooFarBehind',
  lastSeq: number,
): RealtimeEvent {
  return {
    ...connectionBase(stamp),
    type: 'resyncRequired',
    payload: { channelId, code: 'RESYNC_REQUIRED', reason, lastSeq },
  };
}

/** Answers a client ping. */
export function pongFrame(stamp: Stamp, nonce: string): RealtimeEvent {
  return { ...connectionBase(stamp), type: 'pong', payload: { nonce } };
}

/** Reports a bad frame or a limit hit, in the error envelope of docs/api.md. */
export function errorFrame(
  stamp: Stamp,
  code: ErrorCode,
  message: string,
  requestId: string,
): RealtimeEvent {
  return { ...connectionBase(stamp), type: 'error', payload: { code, message, requestId } };
}

/** Keeps a user's other tabs in step. */
export function readStateUpdatedFrame(
  stamp: Stamp,
  channelId: string,
  lastReadSeq: number,
): RealtimeEvent {
  return {
    version: EVENT_VERSION,
    ...stamp,
    scope: 'user',
    ...NO_SCOPE,
    type: 'readStateUpdated',
    payload: { channelId, lastReadSeq },
  };
}

/** Tells a user's socket why its session ended; the server closes the socket right after. */
export function sessionRevokedFrame(
  stamp: Stamp,
  reason: 'signedOut' | 'expired' | 'disabled',
): RealtimeEvent {
  return {
    version: EVENT_VERSION,
    ...stamp,
    scope: 'user',
    ...NO_SCOPE,
    type: 'sessionRevoked',
    payload: { reason },
  };
}

/** The sequenced envelope of one timeline event. */
export interface TimelineFrameInput {
  stamp: Stamp;
  serverId: string;
  channelId: string;
  seq: number;
  /** What happened, with the message as the receiver may see it. */
  change:
    | { type: 'messageCreated' | 'messageEdited'; message: MessageView }
    | { type: 'messageDeleted'; messageId: string; deletedBy: string };
}

/** A channel-scope frame carrying its seq. */
export function timelineFrame(input: TimelineFrameInput): RealtimeEvent {
  const { stamp, serverId, channelId, seq, change } = input;
  const base = { version: EVENT_VERSION, ...stamp, scope: 'channel', serverId, channelId, seq };
  if (change.type === 'messageDeleted') {
    const { messageId, deletedBy } = change;
    return { ...base, type: 'messageDeleted', payload: { messageId, deletedBy } } as RealtimeEvent;
  }
  return { ...base, type: change.type, payload: { message: change.message } } as RealtimeEvent;
}
