import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';

/** A periodic piece of housekeeping; `run` must be safe to repeat. */
export interface Job {
  name: string;
  intervalMs: number;
  run(): Promise<void>;
}

export interface JobRunnerOptions {
  jobs: readonly Job[];
  /** Called with the job name when a run fails; the runner itself never throws. */
  onError(jobName: string, error: unknown): void;
}

export interface JobRunner {
  /** Starts every job on its interval. */
  start(): void;
  /** Runs one job now unless another replica is running it; failures go to `onError`. */
  runNow(jobName: string): Promise<void>;
  /** Stops the timers and waits for runs that are in progress. */
  stop(): Promise<void>;
}

/** Runs `job` inside a transaction holding its advisory lock; does nothing if the lock is taken. */
async function runLocked(db: Database, job: Job): Promise<void> {
  const lockName = 'chatlab-job:' + job.name;
  await db.transaction(async (tx) => {
    const result = await tx.execute<{ isLocked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${lockName}, 0)) AS "isLocked"`,
    );
    if (result.rows[0]?.isLocked !== true) return;
    await job.run();
  });
}

/** Runs jobs under a per-job advisory lock so that only one replica works at a time. */
export function createJobRunner(db: Database, options: JobRunnerOptions): JobRunner {
  const timers = new Set<NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  function runNow(jobName: string): Promise<void> {
    const job = options.jobs.find((candidate) => candidate.name === jobName);
    if (!job) return Promise.reject(new Error(`Unknown job: ${jobName}`));
    const run = runLocked(db, job)
      .catch((error: unknown) => {
        options.onError(job.name, error);
      })
      .finally(() => running.delete(run));
    running.add(run);
    return run;
  }

  return {
    start() {
      for (const job of options.jobs) {
        const timer = setInterval(() => void runNow(job.name), job.intervalMs);
        timer.unref(); // a pending timer must not keep the process alive
        timers.add(timer);
      }
    },
    runNow,
    async stop() {
      for (const timer of timers) clearInterval(timer);
      timers.clear();
      await Promise.all(running);
    },
  };
}
