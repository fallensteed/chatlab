import { planResume } from '../domain/resume';
import type { Connection, FanOutContext } from './fan-out-context';
import { resyncRequiredFrame, subscribeDeniedFrame, subscribedFrame } from './event-frames';
import { replayTo } from './timeline-delivery';

/** Starts a channel's fan-out position; one already running is kept so no event is skipped. */
function markFannedOut(context: FanOutContext, channelId: string, seq: number): void {
  if (!context.fannedOutSeq.has(channelId)) context.fannedOutSeq.set(channelId, seq);
}

/**
 * Subscribes one connection to one channel: checks `channel.read`, then replays, asks for a
 * resync, or goes live, as `planResume` decides.
 */
export async function subscribeToChannel(
  context: FanOutContext,
  connection: Connection,
  channelId: string,
  lastSeq: number | null,
): Promise<void> {
  const { options, subscriptions } = context;
  const access = await options.access.check(connection.caller, channelId);
  if (!access.allowed) {
    connection.send(subscribeDeniedFrame(options.stamp(), channelId, access.code));
    return;
  }
  if (!subscriptions.subscribe(connection.id, channelId)) {
    connection.send(subscribeDeniedFrame(options.stamp(), channelId, 'FORBIDDEN'));
    return;
  }
  const oldest = await options.timeline.oldestRetainedSeq(channelId);
  const plan = planResume(lastSeq, oldest, access.lastSeq, options.maxReplay);
  if (plan.kind === 'resync') {
    markFannedOut(context, channelId, access.lastSeq);
    connection.send(resyncRequiredFrame(options.stamp(), channelId, plan.reason, access.lastSeq));
    return;
  }
  const reached =
    plan.kind === 'replay' ? await replayTo(context, connection.id, channelId, plan.afterSeq) : 0;
  const current = Math.max(access.lastSeq, reached);
  markFannedOut(context, channelId, current);
  connection.send(subscribedFrame(options.stamp(), channelId, current));
}
