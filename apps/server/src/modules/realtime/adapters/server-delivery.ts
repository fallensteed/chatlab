import type { Notification } from '../domain/notification';
import type { Connection, FanOutContext } from './fan-out-context';
import { serverFrame } from './server-frames';
import { dropServerSubscriptions, dropSubscription } from './subscription-drop';

/** Events that also reach the user they are about, who is no longer a member. */
const REACHES_TARGET = new Set([
  'memberLeft',
  'memberRemoved',
  'memberBanned',
  'channelMemberRemoved',
]);
/** Events about a channel that only people who may see that channel receive. */
const CHANNEL_BOUND = new Set([
  'channelCreated',
  'channelUpdated',
  'channelDeleted',
  'channelMemberAdded',
  'channelMemberRemoved',
]);
const MEMBERSHIP_ENDS = new Set(['memberLeft', 'memberRemoved', 'memberBanned']);

/** Decides from current rows whether one user receives the notification. */
async function mayReceive(
  context: FanOutContext,
  notification: Notification,
  serverId: string,
  userId: string,
): Promise<boolean> {
  const { serverEvents } = context.options;
  const { type, channelId } = notification;
  if (REACHES_TARGET.has(type) && notification.userId === userId) return true;
  if (!(await serverEvents.isActiveMember(serverId, userId))) return false;
  if (!CHANNEL_BOUND.has(type) || channelId === undefined) return true;
  return serverEvents.canSeeChannel(channelId, userId);
}

/** The connections whose user may receive the notification; each user is judged once. */
async function receiversOf(context: FanOutContext, notification: Notification, serverId: string) {
  const verdicts = new Map<string, boolean>();
  const receivers: Connection[] = [];
  for (const connection of context.connections.values()) {
    const { userId } = connection.caller;
    if (!verdicts.has(userId)) {
      verdicts.set(userId, await mayReceive(context, notification, serverId, userId));
    }
    if (verdicts.get(userId)) receivers.push(connection);
  }
  return receivers;
}

/** Closes the subscriptions an event takes away, after the receivers have been told. */
async function dropLostAccess(
  context: FanOutContext,
  notification: Notification,
  receivers: Connection[],
): Promise<void> {
  const { type, serverId, channelId, userId } = notification;
  for (const connection of receivers) {
    const isTarget = connection.caller.userId === userId;
    if (type === 'serverDeleted' && serverId !== undefined) {
      await dropServerSubscriptions(context, connection.id, serverId);
    } else if (MEMBERSHIP_ENDS.has(type) && isTarget && serverId !== undefined) {
      await dropServerSubscriptions(context, connection.id, serverId);
    } else if (type === 'channelMemberRemoved' && isTarget && channelId !== undefined) {
      dropSubscription(context, connection.id, channelId);
    } else if (type === 'channelDeleted' && channelId !== undefined) {
      dropSubscription(context, connection.id, channelId);
    }
  }
}

/** Sends a server-scope event to everyone who may see it now, then drops what it revokes. */
export async function deliverServerEvent(
  context: FanOutContext,
  notification: Notification,
): Promise<void> {
  const frame = await serverFrame(
    context.options.serverEvents,
    context.options.stamp(),
    notification,
  );
  if (!frame || notification.serverId === undefined) return;
  const receivers = await receiversOf(context, notification, notification.serverId);
  for (const connection of receivers) connection.send(frame);
  await dropLostAccess(context, notification, receivers);
}
