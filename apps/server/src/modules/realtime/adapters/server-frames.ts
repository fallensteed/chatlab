import type { RealtimeEvent } from '@chatlab/contracts';
import type { Notification } from '../domain/notification';
import type { Stamp } from './event-frames';
import type { ServerEventSource } from './server-events-source';

const EVENT_VERSION = 1;

type Payload = Record<string, unknown>;

/** A deleted server and a disabled one reach members as the same event with a different reason. */
function deletionReason(reason: Notification['reason']): 'deleted' | 'disabled' {
  return reason === 'disabled' ? 'disabled' : 'deleted';
}

/** What the frame says, as far as it can be read from the notification alone. */
function simplePayload(notification: Notification): Payload | null {
  const { type, userId, channelId, reason } = notification;
  if (type === 'serverDeleted') return { reason: deletionReason(reason) };
  if (type === 'channelOrderChanged') return {};
  if (type === 'channelDeleted') return channelId === undefined ? null : { channelId };
  if (type === 'channelMemberRemoved') {
    return channelId === undefined || userId === undefined ? null : { channelId, userId };
  }
  const isMemberEnd = type === 'memberLeft' || type === 'memberRemoved' || type === 'memberBanned';
  return isMemberEnd && userId !== undefined ? { userId } : null;
}

/** Payloads that carry a channel row. */
async function channelPayloadOf(
  source: ServerEventSource,
  notification: Notification,
): Promise<Payload | null> {
  const { type, channelId, userId } = notification;
  if (channelId === undefined) return null;
  const channel = await source.channelView(channelId);
  if (type === 'channelMemberAdded')
    return channel && userId !== undefined ? { channel, userId } : null;
  return channel && { channel };
}

/** Loads the current rows a frame needs; null when its row is gone or the ref is incomplete. */
async function payloadOf(
  source: ServerEventSource,
  notification: Notification,
): Promise<Payload | null> {
  const { type, serverId, userId } = notification;
  if (serverId === undefined) return null;
  if (type === 'serverUpdated') {
    const server = await source.serverView(serverId);
    return server && { server };
  }
  if (type === 'memberJoined' && userId !== undefined) {
    const member = await source.memberView(serverId, userId);
    return member && { member };
  }
  if (type === 'memberRoleChanged' && userId !== undefined) {
    const member = await source.memberView(serverId, userId);
    return member && { userId, role: member.role };
  }
  const isChannelRow = ['channelCreated', 'channelUpdated', 'channelMemberAdded'].includes(type);
  return isChannelRow ? channelPayloadOf(source, notification) : simplePayload(notification);
}

/** The server-scope frame of one bus reference, built from current rows; null if nothing to say. */
export async function serverFrame(
  source: ServerEventSource,
  stamp: Stamp,
  notification: Notification,
): Promise<RealtimeEvent | null> {
  const payload = await payloadOf(source, notification);
  if (payload === null || notification.serverId === undefined) return null;
  return {
    version: EVENT_VERSION,
    ...stamp,
    scope: 'server',
    serverId: notification.serverId,
    channelId: notification.channelId ?? null,
    seq: null,
    type: notification.type,
    payload,
  } as RealtimeEvent;
}
