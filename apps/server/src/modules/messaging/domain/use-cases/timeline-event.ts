import type { MessageRecord, TimelineEventType } from '../message';
import type { MessagingTransaction } from '../ports';

/** Appends the ChannelEvent and publishes its reference, in the caller's transaction. */
export async function emitTimelineEvent(
  tx: MessagingTransaction,
  event: {
    seq: number;
    type: TimelineEventType;
    message: Pick<MessageRecord, 'id' | 'serverId' | 'channelId'>;
    actorId: string;
    at: Date;
  },
): Promise<void> {
  const { message } = event;
  await tx.messages.appendEvent({
    serverId: message.serverId,
    channelId: message.channelId,
    seq: event.seq,
    type: event.type,
    messageId: message.id,
    actorId: event.actorId,
    at: event.at,
  });
  await tx.publish({
    scope: 'channel',
    type: event.type,
    serverId: message.serverId,
    channelId: message.channelId,
    seq: event.seq,
  });
}
