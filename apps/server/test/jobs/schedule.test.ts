import { describe, expect, it, vi } from 'vitest';
import { registeredJobs } from '../../src/jobs';

const MINUTE_MS = 60_000;

describe('registered jobs', () => {
  const work = { cleanUpSessions: vi.fn(), expireUploads: vi.fn(), pruneEvents: vi.fn() };

  it('follows the schedule of docs/workflows.md', () => {
    const jobs = registeredJobs(work);

    expect(jobs.map(({ name, intervalMs }) => [name, intervalMs])).toEqual([
      ['session-cleanup', 5 * MINUTE_MS],
      ['upload-expiry', 5 * MINUTE_MS],
      ['event-prune', 15 * MINUTE_MS],
    ]);
  });

  it('leaves out upload-expiry when no object store is configured', () => {
    const jobs = registeredJobs({ ...work, expireUploads: undefined });

    expect(jobs.map(({ name }) => name)).toEqual(['session-cleanup', 'event-prune']);
  });
});
