import type { Notification } from '../domain/notification';
import type { BusHandler } from '../domain/ports';
import { createSubscriptions } from '../domain/subscriptions';
import type { Connection, FanOutContext, FanOutOptions } from './fan-out-context';
import { deliverServerEvent } from './server-delivery';
import { subscribeToChannel } from './subscribe-channel';
import { dropSubscription, releaseIfUnwatched } from './subscription-drop';
import { deliverReadState, deliverSessionRevoked, drainChannel } from './timeline-delivery';

export type { Connection, FanOutOptions } from './fan-out-context';

export interface FanOut extends BusHandler {
  attach(connection: Connection): void;
  detach(connectionId: string): void;
  /** Handles a subscribe frame; the work of all connections runs one item at a time. */
  subscribe(
    connectionId: string,
    channels: { channelId: string; lastSeq: number | null }[],
  ): Promise<void>;
  unsubscribe(connectionId: string, channelIds: string[]): void;
}

/** Runs work items strictly one after another; a failed item does not stop the next. */
function createQueue(): (work: () => Promise<void>) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return (work) => {
    const run = tail.then(work);
    tail = run.catch(() => undefined);
    return run;
  };
}

async function handleNotification(
  context: FanOutContext,
  notification: Notification,
): Promise<void> {
  if (notification.scope === 'channel' && notification.channelId !== undefined) {
    await drainChannel(context, notification.channelId);
  } else if (notification.type === 'readStateUpdated') {
    await deliverReadState(context, notification);
  } else if (notification.type === 'sessionRevoked') {
    deliverSessionRevoked(context, notification);
  } else if (notification.scope === 'server') {
    await deliverServerEvent(context, notification);
  }
}

async function subscribeAll(
  context: FanOutContext,
  connectionId: string,
  channels: { channelId: string; lastSeq: number | null }[],
): Promise<void> {
  for (const { channelId, lastSeq } of channels) {
    const connection = context.connections.get(connectionId);
    if (!connection) return;
    await subscribeToChannel(context, connection, channelId, lastSeq);
  }
}

/**
 * Delivers bus references and replays to subscribed sockets. Work runs on one queue so a
 * replay never interleaves with live events.
 */
export function createFanOut(options: FanOutOptions): FanOut {
  const context: FanOutContext = {
    options,
    connections: new Map(),
    subscriptions: createSubscriptions(options.maxSubscriptions),
    fannedOutSeq: new Map(),
  };
  const enqueue = createQueue();
  return {
    attach(connection) {
      context.connections.set(connection.id, connection);
      context.subscriptions.open(connection.id, connection.caller.userId);
    },
    detach(connectionId) {
      context.connections.delete(connectionId);
      for (const channelId of context.subscriptions.close(connectionId)) {
        releaseIfUnwatched(context, channelId);
      }
    },
    subscribe: (connectionId, channels) =>
      enqueue(() => subscribeAll(context, connectionId, channels)),
    unsubscribe(connectionId, channelIds) {
      for (const channelId of channelIds) {
        dropSubscription(context, connectionId, channelId);
      }
    },
    onNotification: (notification) => enqueue(() => handleNotification(context, notification)),
    onReconnect: () =>
      enqueue(async () => {
        for (const channelId of context.subscriptions.subscribedChannels()) {
          await drainChannel(context, channelId);
        }
      }),
  };
}
