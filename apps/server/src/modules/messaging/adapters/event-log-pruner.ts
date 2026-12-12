import { lt } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { EventLogPruner } from '../domain/ports';
import { channelEvent } from './schema';

/** Removes old rows of the `channel_event` replay log. */
export function createEventLogPruner(db: Queryable): EventLogPruner {
  return {
    async deleteOlderThan(cutoff) {
      await db.delete(channelEvent).where(lt(channelEvent.at, cutoff));
    },
  };
}
