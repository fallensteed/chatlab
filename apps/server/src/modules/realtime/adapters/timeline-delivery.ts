import type { RealtimeEvent } from '@chatlab/contracts';
import { toMessageView, type TimelineEvent } from '../../messaging';
import type { Notification } from '../domain/notification';
import type { FanOutContext } from './fan-out-context';
import { readStateUpdatedFrame, sessionRevokedFrame, timelineFrame } from './event-frames';

const EVENTS_PER_BATCH = 200;

/** The channel event as one viewer may see it; only the author gets the clientKey. */
export function timelineFrameFor(
  context: FanOutContext,
  channelId: string,
  event: TimelineEvent,
  viewerId: string,
): RealtimeEvent {
  const { message } = event;
  const change =
    event.type === 'messageDeleted'
      ? { type: event.type, messageId: message.id, deletedBy: event.actorId }
      : { type: event.type, message: toMessageView(message, viewerId) };
  return timelineFrame({
    stamp: context.options.stamp(event.at),
    serverId: message.serverId,
    channelId,
    seq: event.seq,
    change,
  });
}

/** The users who may read the channel right now, each checked once. */
async function readersOf(context: FanOutContext, channelId: string): Promise<Set<string>> {
  const allowed = new Set<string>();
  const checked = new Set<string>();
  for (const connectionId of context.subscriptions.connectionsOf(channelId)) {
    const caller = context.connections.get(connectionId)?.caller;
    if (!caller || checked.has(caller.userId)) continue;
    checked.add(caller.userId);
    const access = await context.options.access.check(caller, channelId);
    if (access.allowed) allowed.add(caller.userId);
  }
  return allowed;
}

function deliver(
  context: FanOutContext,
  channelId: string,
  event: TimelineEvent,
  receivers: Set<string>,
): void {
  for (const connectionId of context.subscriptions.connectionsOf(channelId)) {
    const connection = context.connections.get(connectionId);
    if (!connection || !receivers.has(connection.caller.userId)) continue;
    connection.send(timelineFrameFor(context, channelId, event, connection.caller.userId));
  }
}

/**
 * Sends every logged event after the channel's last fanned-out seq to its readers. Reading
 * from the log fills gaps and drops references that were already sent.
 */
export async function drainChannel(context: FanOutContext, channelId: string): Promise<void> {
  if (context.subscriptions.connectionsOf(channelId).length === 0) return;
  for (;;) {
    const after = context.fannedOutSeq.get(channelId) ?? 0;
    const events = await context.options.timeline.eventsAfter(channelId, after, EVENTS_PER_BATCH);
    if (events.length === 0) return;
    const receivers = await readersOf(context, channelId);
    for (const event of events) deliver(context, channelId, event, receivers);
    context.fannedOutSeq.set(channelId, events[events.length - 1]?.seq ?? after);
  }
}

/** Sends the events after `afterSeq` to one connection and returns the last seq sent. */
export async function replayTo(
  context: FanOutContext,
  connectionId: string,
  channelId: string,
  afterSeq: number,
): Promise<number> {
  let reached = afterSeq;
  for (;;) {
    const events = await context.options.timeline.eventsAfter(channelId, reached, EVENTS_PER_BATCH);
    const connection = context.connections.get(connectionId);
    for (const event of events) {
      connection?.send(timelineFrameFor(context, channelId, event, connection.caller.userId));
    }
    reached = events[events.length - 1]?.seq ?? reached;
    if (events.length < EVENTS_PER_BATCH) return reached;
  }
}

/** Tells every socket of the reader about the new read position. */
export async function deliverReadState(
  context: FanOutContext,
  notification: Notification,
): Promise<void> {
  const { userId, channelId } = notification;
  if (userId === undefined || channelId === undefined) return;
  const progress = (await context.options.readState.progressIn(userId, [channelId])).get(channelId);
  if (!progress) return;
  const frame = readStateUpdatedFrame(context.options.stamp(), channelId, progress.lastReadSeq);
  for (const connectionId of context.subscriptions.connectionsOfUser(userId)) {
    context.connections.get(connectionId)?.send(frame);
  }
}

const CLOSE_SESSION_ENDED = 4401;

/** Tells the ended session's sockets (all of the user's when no session is named), then closes them. */
export function deliverSessionRevoked(context: FanOutContext, notification: Notification): void {
  const { userId, sessionId, reason } = notification;
  if (userId === undefined || reason === undefined) return;
  for (const connectionId of context.subscriptions.connectionsOfUser(userId)) {
    const connection = context.connections.get(connectionId);
    if (!connection || (sessionId !== undefined && connection.sessionId !== sessionId)) continue;
    connection.send(sessionRevokedFrame(context.options.stamp(), reason));
    connection.close(CLOSE_SESSION_ENDED, 'session ended');
  }
}
