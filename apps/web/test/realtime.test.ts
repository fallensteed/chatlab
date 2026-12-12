import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MessageView, RealtimeEvent } from '@chatlab/contracts';
import { backoffDelay, startRealtimeClient } from '../src/realtime/socket';
import type { SocketLike } from '../src/realtime/socket';
import {
  addPending,
  applyChannelEvent,
  applyPage,
  discardPending,
  emptyTimeline,
  failPending,
  MAX_RENDERED_ROWS,
  resetForResync,
  visibleMessages,
} from '../src/realtime/timeline-store';

const id = (n: number): string => `0192f0f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-12T10:00:00.000Z';

function message(seq: number, extra: Partial<MessageView> = {}): MessageView {
  return {
    id: id(seq),
    channelId: id(900),
    serverId: id(901),
    seq,
    author: { id: id(1), displayName: 'Alice' },
    body: `m${String(seq)}`,
    state: 'live',
    createdAt: at,
    editedAt: null,
    attachments: [],
    ...extra,
  };
}
const envelope = {
  version: 1,
  id: id(800),
  at,
  scope: 'channel',
  serverId: id(901),
  channelId: id(900),
};
const created = (m: MessageView): RealtimeEvent =>
  ({ ...envelope, type: 'messageCreated', seq: m.seq, payload: { message: m } }) as RealtimeEvent;

describe('timeline store', () => {
  it('applies a gap-free sequence in order and drops duplicates and old seqs', () => {
    let timeline = emptyTimeline;
    for (const seq of [1, 2, 3, 2, 1, 3])
      timeline = applyChannelEvent(timeline, created(message(seq)));
    expect(timeline.messages.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(timeline.lastSeq).toBe(3);
  });

  it('applies edits and turns deletes into tombstones', () => {
    let timeline = applyChannelEvent(emptyTimeline, created(message(1)));
    timeline = applyChannelEvent(timeline, {
      ...envelope,
      type: 'messageEdited',
      seq: 2,
      payload: { message: message(1, { body: 'new', editedAt: at }) },
    } as RealtimeEvent);
    expect(timeline.messages[0]?.body).toBe('new');
    timeline = applyChannelEvent(timeline, {
      ...envelope,
      type: 'messageDeleted',
      seq: 3,
      payload: { messageId: id(1), deletedBy: id(1) },
    } as RealtimeEvent);
    expect(timeline.messages[0]).toMatchObject({ state: 'deleted', body: null });
    expect(
      applyChannelEvent(timeline, {
        ...envelope,
        type: 'typingStarted',
        seq: null,
        payload: { userId: id(1) },
      } as RealtimeEvent),
    ).toBe(timeline);
  });

  it('reconciles a pending message by clientKey, and keeps failed ones for retry', () => {
    const key = id(77);
    let timeline = addPending(emptyTimeline, key, 'hi');
    timeline = failPending(timeline, key);
    expect(timeline.pending[0]?.status).toBe('failed');
    timeline = addPending(timeline, key, 'hi');
    expect(timeline.pending).toHaveLength(1);
    timeline = applyChannelEvent(timeline, created(message(1, { clientKey: key })));
    expect(timeline.pending).toEqual([]);
    expect(discardPending(addPending(emptyTimeline, key, 'x'), key).pending).toEqual([]);
  });

  it('merges pages, renders at most 200 rows and clears on resync keeping unsent messages', () => {
    const items = Array.from({ length: 250 }, (_, index) => message(250 - index));
    let timeline = applyPage(emptyTimeline, items, 'cursor');
    expect(visibleMessages(timeline)).toHaveLength(MAX_RENDERED_ROWS);
    expect(timeline).toMatchObject({ lastSeq: 250, nextCursor: 'cursor' });
    expect(applyPage(emptyTimeline, [], null).lastSeq).toBeNull();
    timeline = resetForResync(addPending(timeline, id(5), 'keep'));
    expect(timeline).toMatchObject({ messages: [], lastSeq: null });
    expect(timeline.pending).toHaveLength(1);
  });
});

const sockets: FakeSocket[] = [];

class FakeSocket implements SocketLike {
  readyState = 1;
  sent: string[] = [];
  onmessage: ((message: MessageEvent<unknown>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  constructor() {
    sockets.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
}

describe('backoff', () => {
  it('grows 1, 2, 4 ... capped at 30 s with jitter', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => backoffDelay(n, 1))).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
    expect(backoffDelay(3, 0.5)).toBe(4000);
    expect(backoffDelay(3, 0)).toBe(0);
  });
});

describe('realtime client', () => {
  afterEach(() => {
    vi.useRealTimers();
    sockets.length = 0;
  });
  const ready = {
    ...envelope,
    type: 'ready',
    scope: 'connection',
    serverId: null,
    channelId: null,
    seq: null,
    payload: { userId: id(1), heartbeatSeconds: 30 },
  };

  it('reports status, parses frames, ignores junk, reconnects with backoff and resets after ready', () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const statuses: string[] = [];
    const client = startRealtimeClient({
      createSocket: () => new FakeSocket(),
      random: () => 1,
      onEvent: (event) => events.push(event.type),
      onStatus: (status) => statuses.push(status),
    });
    const first = sockets[0] as FakeSocket;
    first.onmessage?.(new MessageEvent('message', { data: 'not json' }));
    first.onmessage?.(new MessageEvent('message', { data: 42 }));
    first.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'nope' }) }));
    first.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
    client.send({ type: 'ping', nonce: 'n' });
    expect(first.sent).toHaveLength(1);
    expect(events).toEqual(['ready']);
    first.onclose?.(new CloseEvent('close'));
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    const second = sockets[1] as FakeSocket;
    second.onclose?.(new CloseEvent('close'));
    vi.advanceTimersByTime(2000);
    expect(sockets).toHaveLength(3);
    (sockets[2] as FakeSocket).onmessage?.(
      new MessageEvent('message', { data: JSON.stringify(ready) }),
    );
    (sockets[2] as FakeSocket).onclose?.(new CloseEvent('close'));
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(4);
    expect(statuses).toContain('offline');
    expect(statuses).toContain('online');
    const last = sockets[3] as FakeSocket;
    last.readyState = 0;
    client.send({ type: 'ping', nonce: 'n' });
    expect(last.sent).toEqual([]);
    client.stop();
    last.onclose?.(new CloseEvent('close'));
    vi.advanceTimersByTime(60000);
    expect(sockets).toHaveLength(4);
  });
});
