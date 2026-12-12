import { afterEach, describe, expect, it, vi } from 'vitest';
import { createJobRunner, type Job, type JobRunner } from '../../src/jobs';
import { useTestDatabase } from '../support/db';

const INTERVAL_MS = 1000;

function deferred() {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release };
}

describe('job runner', () => {
  const database = useTestDatabase();
  const runners: JobRunner[] = [];
  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(runners.splice(0).map((runner) => runner.stop()));
  });
  function runnerOf(jobs: Job[], onError = vi.fn()): JobRunner {
    const runner = createJobRunner(database.db, { jobs, onError });
    runners.push(runner);
    return runner;
  }

  it('runs a job once when two replicas fire at the same moment', async () => {
    const gate = deferred();
    let started = 0;
    const job: Job = {
      name: 'shared',
      intervalMs: INTERVAL_MS,
      run: async () => {
        started += 1;
        await gate.released;
      },
    };
    const first = runnerOf([job]);
    const second = runnerOf([job]);

    const firstRun = first.runNow('shared');
    await vi.waitFor(() => {
      expect(started).toBe(1);
    });
    await second.runNow('shared');
    gate.release();
    await firstRun;

    expect(started).toBe(1);
  });

  it('logs a failing job and runs it again on the next tick', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const onError = vi.fn();
    const secondRun = deferred();
    let runs = 0;
    const job: Job = {
      name: 'flaky',
      intervalMs: INTERVAL_MS,
      run: () => {
        runs += 1;
        if (runs === 1) return Promise.reject(new Error('boom'));
        secondRun.release();
        return Promise.resolve();
      },
    };
    runnerOf([job], onError).start();

    await vi.advanceTimersByTimeAsync(INTERVAL_MS);
    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledWith('flaky', new Error('boom'));
    });
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);
    await secondRun.released;

    expect(runs).toBe(2);
  });

  it('stops every timer and waits for a running job when closed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const gate = deferred();
    let runs = 0;
    const job: Job = {
      name: 'slow',
      intervalMs: INTERVAL_MS,
      run: async () => {
        runs += 1;
        await gate.released;
      },
    };
    const runner = runnerOf([job]);
    runner.start();
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);
    await vi.waitFor(() => {
      expect(runs).toBe(1);
    });

    let isStopped = false;
    const stopping = runner.stop().then(() => {
      isStopped = true;
    });
    await vi.advanceTimersByTimeAsync(INTERVAL_MS * 5);
    expect(isStopped).toBe(false);
    gate.release();
    await stopping;

    expect(runs).toBe(1);
  });
});
