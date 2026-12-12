import { describe, expect, it } from 'vitest';
import { planResume, type ResumePlan } from '../../../src/modules/realtime/domain/resume';
import { createSubscriptions } from '../../../src/modules/realtime/domain/subscriptions';

const MAX_REPLAY = 1000;

describe('planResume', () => {
  const cases: [string, number | null, number | null, number, ResumePlan][] = [
    ['a null lastSeq asks for live events only', null, 1, 50, { kind: 'live' }],
    ['a lastSeq inside the log replays after it', 40, 1, 50, { kind: 'replay', afterSeq: 40 }],
    [
      'a lastSeq just below the oldest retained still replays',
      4,
      5,
      50,
      { kind: 'replay', afterSeq: 4 },
    ],
    [
      'a lastSeq older than the oldest minus one needs a resync',
      3,
      5,
      50,
      { kind: 'resync', reason: 'retention' },
    ],
    [
      'an empty log counts as retained from last_seq + 1',
      50,
      null,
      50,
      { kind: 'replay', afterSeq: 50 },
    ],
    [
      'an empty log with an older client needs a resync',
      10,
      null,
      50,
      { kind: 'resync', reason: 'retention' },
    ],
    ['exactly the replay cap behind replays', 0, 1, MAX_REPLAY, { kind: 'replay', afterSeq: 0 }],
    [
      'more than the replay cap behind needs a resync',
      0,
      1,
      MAX_REPLAY + 1,
      { kind: 'resync', reason: 'tooFarBehind' },
    ],
  ];

  it.each(cases)('%s', (_name, lastSeq, oldest, lastSeqOfChannel, expected) => {
    expect(planResume(lastSeq, oldest, lastSeqOfChannel, MAX_REPLAY)).toEqual(expected);
  });
});

describe('subscriptions', () => {
  it('lists connections per channel and drops a closed connection everywhere', () => {
    const subscriptions = createSubscriptions(2);
    subscriptions.open('a', 'ada');
    subscriptions.open('b', 'bob');
    subscriptions.subscribe('a', 'c1');
    subscriptions.subscribe('b', 'c1');
    subscriptions.subscribe('b', 'c2');

    expect(subscriptions.connectionsOf('c1')).toEqual(['a', 'b']);
    expect(subscriptions.close('b')).toEqual(['c1', 'c2']);

    expect(subscriptions.connectionsOf('c1')).toEqual(['a']);
    expect(subscriptions.subscribedChannels()).toEqual(['c1']);
    expect(subscriptions.channelsOf('b')).toEqual([]);
  });

  it('refuses a channel beyond the per-connection maximum but accepts a repeat', () => {
    const subscriptions = createSubscriptions(1);
    subscriptions.open('a', 'ada');

    expect(subscriptions.subscribe('a', 'c1')).toBe(true);
    expect(subscriptions.subscribe('a', 'c1')).toBe(true);
    expect(subscriptions.subscribe('a', 'c2')).toBe(false);
    expect(subscriptions.subscribe('ghost', 'c1')).toBe(false);
  });

  it('unsubscribes one channel and finds connections by user', () => {
    const subscriptions = createSubscriptions(5);
    subscriptions.open('a', 'ada');
    subscriptions.open('b', 'ada');
    subscriptions.subscribe('a', 'c1');

    subscriptions.unsubscribe('a', 'c1');

    expect(subscriptions.channelsOf('a')).toEqual([]);
    expect(subscriptions.subscribedChannels()).toEqual([]);
    expect(subscriptions.connectionsOfUser('ada')).toEqual(['a', 'b']);
  });
});
