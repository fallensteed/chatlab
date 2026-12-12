import { describe, expect, it } from 'vitest';
import { createServerEventSource } from '../../../src/modules/realtime/adapters/server-events-source';
import { useTestDatabase } from '../../support/db';

const UNKNOWN = '00000000-0000-4000-8000-0000000000ff';

describe('server event source', () => {
  const database = useTestDatabase();

  it('finds nothing for ids that do not exist', async () => {
    const source = createServerEventSource(database.db);

    expect(await source.serverView(UNKNOWN)).toBeNull();
    expect(await source.channelView(UNKNOWN)).toBeNull();
    expect(await source.memberView(UNKNOWN, UNKNOWN)).toBeNull();
    expect(await source.isActiveMember(UNKNOWN, UNKNOWN)).toBe(false);
    expect(await source.canSeeChannel(UNKNOWN, UNKNOWN)).toBe(false);
    expect(await source.serverOfChannel(UNKNOWN)).toBeNull();
  });
});
