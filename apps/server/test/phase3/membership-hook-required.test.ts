import { describe, expect, it } from 'vitest';
import { createServers, type ServersOptions } from '../../src/modules/servers';
import { useTestDatabase } from '../support/db';

describe('membership ended hook wiring', () => {
  const database = useTestDatabase();

  it('refuses to build the servers module without a membershipEndedHook', () => {
    const unwired = {
      creationPolicy: { current: () => Promise.resolve('everyone') },
      inviteAcceptRateLimitPerMinute: 10,
    } as unknown as ServersOptions;

    expect(() => createServers(database.db, unwired)).toThrow(/membershipEndedHook/);
  });
});
