import type { FanOutContext } from './fan-out-context';

/** Stops tracking a channel's fan-out position once nobody listens to it. */
export function releaseIfUnwatched(context: FanOutContext, channelId: string): void {
  if (context.subscriptions.connectionsOf(channelId).length === 0) {
    context.fannedOutSeq.delete(channelId);
  }
}

/** Removes one connection's subscription to one channel. */
export function dropSubscription(
  context: FanOutContext,
  connectionId: string,
  channelId: string,
): void {
  context.subscriptions.unsubscribe(connectionId, channelId);
  releaseIfUnwatched(context, channelId);
}

/** Removes every subscription of one connection to channels of one server. */
export async function dropServerSubscriptions(
  context: FanOutContext,
  connectionId: string,
  serverId: string,
): Promise<void> {
  for (const channelId of context.subscriptions.channelsOf(connectionId)) {
    if ((await context.options.serverEvents.serverOfChannel(channelId)) === serverId) {
      dropSubscription(context, connectionId, channelId);
    }
  }
}
