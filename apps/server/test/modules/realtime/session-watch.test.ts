import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PING_INTERVAL_MS, watchSession } from '../../../src/modules/realtime/http/socket-guards';

describe('watchSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports expiry once, at the first heartbeat that finds the session gone', async () => {
    const answers = [true, false];
    const onExpired = vi.fn();
    watchSession({
      isUsable: () => Promise.resolve(answers.shift() ?? false),
      onExpired,
      onError: () => undefined,
    });

    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
    expect(onExpired).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS * 3);

    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('reports a failed check and keeps watching', async () => {
    const failure = new Error('database down');
    const onError = vi.fn();
    watchSession({
      isUsable: () => Promise.reject(failure),
      onExpired: () => undefined,
      onError,
    });

    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS * 2);

    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it('stops asking once stopped', async () => {
    const isUsable = vi.fn(() => Promise.resolve(true));
    const stop = watchSession({ isUsable, onExpired: () => undefined, onError: () => undefined });

    stop();
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS * 2);

    expect(isUsable).not.toHaveBeenCalled();
  });
});
