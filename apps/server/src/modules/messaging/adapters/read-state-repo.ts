import { and, count, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import { channel } from '../../channels';
import type { ReadProgress } from '../../channels';
import type { ReadStateRepo } from '../domain/ports';
import { message, readState } from './schema';

/** Reads progress for many channels in one query: channels with no row count from seq 0. */
export function createReadStateReader(handle: Queryable): Pick<ReadStateRepo, 'progressIn'> {
  return {
    async progressIn(userId, channelIds) {
      const progress = new Map<string, ReadProgress>();
      if (channelIds.length === 0) return progress;
      const lastRead = sql`coalesce(${readState.lastReadSeq}, 0)`;
      const rows = await handle
        .select({
          channelId: channel.id,
          lastReadSeq: lastRead.mapWith(Number),
          unreadCount: count(message.id),
        })
        .from(channel)
        .leftJoin(readState, and(eq(readState.channelId, channel.id), eq(readState.userId, userId)))
        .leftJoin(
          message,
          and(
            eq(message.channelId, channel.id),
            eq(message.state, 'live'),
            gt(message.seq, lastRead),
          ),
        )
        .where(inArray(channel.id, channelIds))
        .groupBy(channel.id, readState.lastReadSeq);
      for (const { channelId, ...row } of rows) progress.set(channelId, row);
      return progress;
    },
  };
}

/** Stores read progress; the row only ever moves forward. */
export function createReadStateRepo(handle: Queryable): ReadStateRepo {
  return {
    ...createReadStateReader(handle),
    async advance(target) {
      const moved = await handle
        .insert(readState)
        .values({
          serverId: target.serverId,
          channelId: target.channelId,
          userId: target.userId,
          lastReadSeq: target.lastReadSeq,
          updatedAt: target.now,
        })
        .onConflictDoUpdate({
          target: [readState.userId, readState.channelId],
          set: { lastReadSeq: target.lastReadSeq, updatedAt: target.now },
          setWhere: sql`${readState.lastReadSeq} < excluded.last_read_seq`,
        })
        .returning({ channelId: readState.channelId });
      return moved.length > 0;
    },
  };
}
