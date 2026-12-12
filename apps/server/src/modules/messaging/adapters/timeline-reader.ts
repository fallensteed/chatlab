import { asc, and, eq, gt, min } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import { appUser } from '../../identity';
import type { TimelineReader } from '../domain/ports';
import { messageColumns, toMessageRecord } from './message-repo';
import { channelEvent, message } from './schema';
import { timelineEventTypeSchema } from './stored-values';

/** Reads the replay log with the messages it points to as they are now. */
export function createTimelineReader(handle: Queryable): TimelineReader {
  return {
    async eventsAfter(channelId, afterSeq, limit) {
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
      return rows.map(({ eventSeq, eventType, actorId, at, ...row }) => ({
        seq: eventSeq,
        type: timelineEventTypeSchema.parse(eventType),
        actorId,
        at,
        message: toMessageRecord(row),
      }));
    },
    async oldestRetainedSeq(channelId) {
      const [row] = await handle
        .select({ oldest: min(channelEvent.seq) })
        .from(channelEvent)
        .where(eq(channelEvent.channelId, channelId));
      return row?.oldest ?? null;
    },
  };
}
