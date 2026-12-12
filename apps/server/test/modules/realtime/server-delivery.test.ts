import type { RealtimeEvent } from '@chatlab/contracts';
import { describe, expect, it } from 'vitest';
import { createFanOut } from '../../../src/modules/realtime/adapters/fan-out';
import type { ServerEventSource } from '../../../src/modules/realtime/adapters/server-events-source';
import type { Notification } from '../../../src/modules/realtime/domain/notification';

const SERVER = '00000000-0000-4000-8000-0000000000a1';
const CHANNEL = '00000000-0000-4000-8000-0000000000b1';
const ADA = '00000000-0000-4000-8000-0000000000c1';
const BOB = '00000000-0000-4000-8000-0000000000c2';
const channelView = { id: CHANNEL, name: 'vault', topic: '', visibility: 'private', lastSeq: 0 };

/** Ada is a member and may see the channel; bob is a member who may not; the rest do not exist. */
function fakeSource(rows: {
  channel: boolean;
  server: boolean;
  member: boolean;
}): ServerEventSource {
  return {
    serverView: () =>
      Promise.resolve(rows.server ? { id: SERVER, name: 'Lab', visibility: 'public' } : null),
    channelView: () => Promise.resolve(rows.channel ? (channelView as never) : null),
    memberView: () =>
      Promise.resolve(rows.member ? { userId: ADA, displayName: 'ada', role: 'member' } : null),
    isActiveMember: () => Promise.resolve(true),
    canSeeChannel: (_channelId, userId) => Promise.resolve(userId === ADA),
    serverOfChannel: () => Promise.resolve(SERVER),
  };
}

function setup(rows = { channel: true, server: true, member: true }) {
  const fanOut = createFanOut({
    timeline: {} as never,
    access: { check: () => Promise.resolve({ allowed: true, serverId: SERVER, lastSeq: 0 }) },
    serverEvents: fakeSource(rows),
    readState: {} as never,
    maxReplay: 10,
    maxSubscriptions: 10,
    stamp: () => ({ id: ADA, at: '2026-01-01T00:00:00.000Z' }),
  });
  const received: Record<string, RealtimeEvent[]> = {};
  const closed: string[] = [];
  const attach = (id: string, userId: string, sessionId: string) => {
    received[id] = [];
    fanOut.attach({
      id,
      sessionId,
      caller: { userId, displayName: id, userStatus: 'active', isAppAdmin: false, requestId: 'r' },
      send: (frame) => received[id]?.push(frame),
      close: (code) => closed.push(`${id}:${String(code)}`),
    });
  };
  attach('ada-tab', ADA, 's1');
  attach('ada-phone', ADA, 's2');
  attach('bob-tab', BOB, 's3');
  return { fanOut, received, closed };
}

const typesFor = (received: Record<string, RealtimeEvent[]>, id: string) =>
  received[id]?.map((frame) => frame.type);

describe('server-scope delivery', () => {
  const base = { scope: 'server', serverId: SERVER } as const;
  it.each<[string, Partial<Notification> & { type: string }, string[]]>([
    ['a serverUpdated whose server is gone', { type: 'serverUpdated' }, []],
    ['a memberJoined without a user', { type: 'memberJoined' }, []],
    ['a memberLeft without a user', { type: 'memberLeft' }, []],
    ['a channelCreated without a channel', { type: 'channelCreated' }, []],
    ['a channelMemberAdded without a user', { type: 'channelMemberAdded', channelId: CHANNEL }, []],
    ['a channelDeleted without a channel', { type: 'channelDeleted' }, []],
    [
      'a channelMemberRemoved without a user',
      { type: 'channelMemberRemoved', channelId: CHANNEL },
      [],
    ],
    ['an unknown type', { type: 'somethingNew' }, []],
  ])('sends nothing for %s', async (_label, notification) => {
    const { fanOut, received } = setup({ channel: false, server: false, member: false });

    await fanOut.onNotification({ ...base, ...notification });

    expect(received['ada-tab']).toEqual([]);
  });

  it.each([
    ['serverDeleted', { reason: 'deleted' }],
    ['channelOrderChanged', {}],
  ])('sends %s to members with its fixed payload', async (type, payload) => {
    const { fanOut, received } = setup();

    await fanOut.onNotification({ ...base, type });

    expect(received['ada-tab']?.[0]?.payload).toEqual(payload);
  });

  it('sends nothing for a reference without a server', async () => {
    const { fanOut, received } = setup();

    await fanOut.onNotification({ scope: 'server', type: 'serverUpdated' });

    expect(received['ada-tab']).toEqual([]);
  });

  it('sends channelMemberAdded with the channel to those who may see it, not to other members', async () => {
    const { fanOut, received } = setup();

    await fanOut.onNotification({
      ...base,
      type: 'channelMemberAdded',
      channelId: CHANNEL,
      userId: BOB,
    });

    expect(received['ada-tab']?.[0]?.payload).toEqual({ channel: channelView, userId: BOB });
    expect(typesFor(received, 'bob-tab')).toEqual([]);
  });

  it('sends memberRoleChanged to members with the user and the current role', async () => {
    const { fanOut, received } = setup();

    await fanOut.onNotification({ ...base, type: 'memberRoleChanged', userId: ADA });

    expect(received['bob-tab']?.[0]?.payload).toEqual({ userId: ADA, role: 'member' });
  });

  it('sends memberJoined to members and channelMemberRemoved to the removed user', async () => {
    const { fanOut, received } = setup();

    await fanOut.onNotification({ ...base, type: 'memberJoined', userId: ADA });
    await fanOut.onNotification({
      ...base,
      type: 'channelMemberRemoved',
      channelId: CHANNEL,
      userId: BOB,
    });

    expect(received['ada-phone']?.[0]?.payload).toEqual({
      member: { userId: ADA, displayName: 'ada', role: 'member' },
    });
    expect(received['bob-tab']?.map((frame) => frame.payload)).toContainEqual({
      channelId: CHANNEL,
      userId: BOB,
    });
  });

  it('drops the subscriptions of everyone to a deleted channel', async () => {
    const { fanOut, received } = setup();
    await fanOut
      .subscribe('ada-tab', [{ channelId: CHANNEL, lastSeq: null }])
      .catch(() => undefined);

    await fanOut.onNotification({ ...base, type: 'channelDeleted', channelId: CHANNEL });

    expect(typesFor(received, 'ada-tab')).toContain('channelDeleted');
  });

  it('closes every socket of a user when no session is named, and only that user', async () => {
    const { fanOut, received, closed } = setup();

    await fanOut.onNotification({
      scope: 'user',
      type: 'sessionRevoked',
      userId: ADA,
      reason: 'disabled',
    });

    expect(closed).toEqual(['ada-tab:4401', 'ada-phone:4401']);
    expect(received['ada-phone']?.[0]?.payload).toEqual({ reason: 'disabled' });
    expect(received['bob-tab']).toEqual([]);
  });

  it('ignores a sessionRevoked without a user or a reason', async () => {
    const { fanOut, closed } = setup();

    await fanOut.onNotification({ scope: 'user', type: 'sessionRevoked', reason: 'expired' });
    await fanOut.onNotification({ scope: 'user', type: 'sessionRevoked', userId: ADA });

    expect(closed).toEqual([]);
  });
});
