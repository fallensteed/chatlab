import type { EventLogPruner } from '../ports';

const MS_PER_HOUR = 3_600_000;

export interface PruneEventsDependencies {
  events: EventLogPruner;
  retentionHours: number;
  now: () => Date;
}

/** Deletes channel events older than the retention window; later resumes get a resync. */
export async function pruneEvents(deps: PruneEventsDependencies): Promise<void> {
  const cutoff = new Date(deps.now().getTime() - deps.retentionHours * MS_PER_HOUR);
  await deps.events.deleteOlderThan(cutoff);
}
