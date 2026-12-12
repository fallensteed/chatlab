import { ApiError } from './errors';

const ONE_MINUTE_MS = 60_000;

export interface UserRateLimiter {
  /** Counts one use by the user; throws `RATE_LIMITED` once the limit for the window is passed. */
  hit(userId: string): void;
}

interface Window {
  startedAt: number;
  hits: number;
}

/** A per-user fixed window limiter held in memory; one server process owns all users. */
export function createUserRateLimiter(options: {
  limitPerMinute: number;
  now: () => Date;
}): UserRateLimiter {
  const windows = new Map<string, Window>();
  return {
    hit(userId) {
      const at = options.now().getTime();
      const current = windows.get(userId);
      const window =
        current && at - current.startedAt < ONE_MINUTE_MS ? current : { startedAt: at, hits: 0 };
      window.hits += 1;
      windows.set(userId, window);
      if (window.hits > options.limitPerMinute) {
        throw new ApiError('RATE_LIMITED', 'Too many requests');
      }
    },
  };
}
