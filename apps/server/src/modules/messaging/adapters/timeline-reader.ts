import { asc, and, eq, gt, min } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import { appUser } from '../../identity';
import { present } from '../../servers';
import { withAttachments } from '../domain/message';
import type { AttachmentStore, TimelineEvent, TimelineReader } from '../domain/ports';
import { messageColumns, toMessageRecord } from './message-repo';
import { channelEvent, message } from './schema';
import { timelineEventTypeSchema } from './stored-values';

/** The events after `afterSeq`, each with the message it points to and that message's attachments. */
async function readEventsAfter(
  handle: Queryable,
  attachments: AttachmentStore,
  channelId: string,
  afterSeq: number,
  limit: number,
): Promise<TimelineEvent[]> {
  const rows = await handle
    .select({
      ...messageColumns,
      eventSeq: channelEvent.seq,
      eventType: channelEvent.type,
      actorId: channelEvent.actorId,
      at: channelEvent.at,
    })
    .from(channelEvent)
    .innerJoin(message, eq(message.id, channelEvent.messageId))
    .innerJoin(appUser, eq(appUser.id, message.authorId))
    .where(and(eq(channelEvent.channelId, channelId), gt(channelEvent.seq, afterSeq)))
    .orderBy(asc(channelEvent.seq))
    .limit(limit);
  const messages = await withAttachments(
    attachments,
    rows.map((row) => toMessageRecord(row)),
  );
  return rows.map(({ eventSeq, eventType, actorId, at }, index) => ({
    seq: eventSeq,
    type: timelineEventTypeSchema.parse(eventType),
    actorId,
    at,
    message: present(messages[index]),
  }));
}

/** Reads the replay log with the messages it points to as they are now. */
export function createTimelineReader(
  handle: Queryable,
  attachments: AttachmentStore,
): TimelineReader {
  return {
    eventsAfter: (channelId, afterSeq, limit) =>
      readEventsAfter(handle, attachments, channelId, afterSeq, limit),
    async oldestRetainedSeq(channelId) {
      const [row] = await handle
        .select({ oldest: min(channelEvent.seq) })
        .from(channelEvent)
        .where(eq(channelEvent.channelId, channelId));
      return row?.oldest ?? null;
    },
  };
}
