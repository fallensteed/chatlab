import { describe, expect, it } from 'vitest';
import { notificationSchema } from '../../../src/modules/realtime';

const CHANNEL_ID = '00000000-0000-4000-8000-000000000001';
const SERVER_ID = '00000000-0000-4000-8000-000000000002';
const channelRef = {
  scope: 'channel',
  type: 'messageCreated',
  serverId: SERVER_ID,
  channelId: CHANNEL_ID,
  seq: 4,
};

describe('notificationSchema', () => {
  it('accepts a reference with ids and a sequence', () => {
    expect(notificationSchema.parse(channelRef)).toEqual(channelRef);
  });

  it.each([['body'], ['name']])('refuses a ref carrying the content key %s', (key) => {
    const result = notificationSchema.safeParse({ ...channelRef, [key]: 'hello' });

    expect(result.success).toBe(false);
  });

  it('refuses an id that is not a uuid', () => {
    expect(notificationSchema.safeParse({ ...channelRef, channelId: 'x' }).success).toBe(false);
  });

  it('stays far below the 8000-byte NOTIFY cap', () => {
    const full = {
      scope: 'channel',
      type: 'x'.repeat(64),
      serverId: SERVER_ID,
      channelId: CHANNEL_ID,
      seq: Number.MAX_SAFE_INTEGER,
      userId: SERVER_ID,
      sessionId: SERVER_ID,
    };

    expect(JSON.stringify(notificationSchema.parse(full)).length).toBeLessThan(500);
  });
});
