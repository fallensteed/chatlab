import type { Job } from './runner';

export { createJobRunner, type Job, type JobRunner, type JobRunnerOptions } from './runner';

const MINUTE_MS = 60_000;
const SESSION_CLEANUP_INTERVAL_MS = 5 * MINUTE_MS;
const UPLOAD_EXPIRY_INTERVAL_MS = 5 * MINUTE_MS;
const EVENT_PRUNE_INTERVAL_MS = 15 * MINUTE_MS;

export interface JobWork {
  cleanUpSessions: () => Promise<void>;
  /** Undefined when no object store is configured. */
  expireUploads: (() => Promise<void>) | undefined;
  pruneEvents: () => Promise<void>;
}

/** The jobs of docs/workflows.md#periodic-jobs that exist so far, with their intervals. */
export function registeredJobs(work: JobWork): Job[] {
  const jobs: Job[] = [
    { name: 'session-cleanup', intervalMs: SESSION_CLEANUP_INTERVAL_MS, run: work.cleanUpSessions },
  ];
  if (work.expireUploads) {
    jobs.push({
      name: 'upload-expiry',
      intervalMs: UPLOAD_EXPIRY_INTERVAL_MS,
      run: work.expireUploads,
    });
  }
  jobs.push({ name: 'event-prune', intervalMs: EVENT_PRUNE_INTERVAL_MS, run: work.pruneEvents });
  return jobs;
}
