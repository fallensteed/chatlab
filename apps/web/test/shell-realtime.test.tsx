import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeEvent } from '@chatlab/contracts';
import { AppShell } from '../src/app-shell';
import { isMemberEvent, reactionTo } from '../src/realtime/shell-events';
import { TimelineScreen } from '../src/screens/timeline/TimelineScreen';
import {
  channel,
  cid,
  installApi,
  json,
  ME,
  openAt,
  page,
  SA,
  SB,
  SERVER_A,
  SERVER_B,
} from './support';

const at = '2026-12-12T10:00:00.000Z';
const uuid = (n: number): string => `0192f0f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OTHER = uuid(2);

const event = (type: string, scope: string, serverId: string | null, extra: object = {}) =>
  ({
    type,
    version: 1,
    id: uuid(700),
    at,
    scope,
    serverId,
    channelId: null,
    seq: null,
    payload: {},
    ...extra,
  }) as unknown as RealtimeEvent;
const context = { userId: ME.id, serverId: SA, channelId: cid(1) };

describe('isMemberEvent', () => {
  it('is true for member events of the open server only', () => {
    expect(isMemberEvent(event('memberBanned', 'server', SA), context)).toBe(true);
    expect(isMemberEvent(event('memberBanned', 'server', SB), context)).toBe(false);
    expect(isMemberEvent(event('channelCreated', 'server', SA), context)).toBe(false);
  });
});

describe('reactionTo', () => {
  it('refreshes on lists events, ignores other servers and unrelated frames', () => {
    expect(reactionTo(event('ready', 'connection', null), context)).toBe('refresh');
    expect(reactionTo(event('channelCreated', 'server', SA), context)).toBe('refresh');
    expect(reactionTo(event('memberJoined', 'server', SA), context)).toBe('refresh');
    expect(reactionTo(event('channelCreated', 'server', SB), context)).toBe('ignore');
    expect(reactionTo(event('pong', 'connection', null), context)).toBe('ignore');
  });

  it('leaves when the open server or channel is lost or the user is removed', () => {
    const leave = (type: string, serverId: string, payload: object) =>
      reactionTo(event(type, 'server', serverId, { payload }), context);
    expect(leave('serverDeleted', SA, { reason: 'deleted' })).toBe('leave');
    expect(leave('channelDeleted', SA, { channelId: cid(1) })).toBe('leave');
    expect(leave('channelDeleted', SA, { channelId: cid(2) })).toBe('refresh');
    expect(leave('memberRemoved', SA, { userId: ME.id })).toBe('leave');
    expect(leave('memberBanned', SA, { userId: OTHER })).toBe('refresh');
    expect(leave('channelMemberRemoved', SA, { channelId: cid(1), userId: ME.id })).toBe('leave');
  });
});

class FakeSocket {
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
  emit(frame: unknown): void {
    act(() => {
      this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(frame) }));
    });
  }
}
const sockets: FakeSocket[] = [];

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  sockets.length = 0;
  cleanup();
  vi.unstubAllGlobals();
});

describe('shell socket', () => {
  it('subscribes to every channel after ready, raises badges and leaves on server deletion', async () => {
    let unread = 0;
    installApi({
      'GET /api/me': () => json(200, ME),
      'GET /api/servers': () => page([SERVER_A, SERVER_B]),
      [`GET /api/servers/${SA}/channels`]: () =>
        json(200, {
          items: [channel(cid(1), 'general'), channel(cid(2), 'random', { unreadCount: unread })],
        }),
    });
    openAt(`/s/${SA}/c/${cid(1)}`);
    render(<AppShell />);
    await screen.findByText('random');
    const shell = sockets[0] as FakeSocket;
    shell.emit(
      event('ready', 'connection', null, { payload: { userId: ME.id, heartbeatSeconds: 30 } }),
    );
    expect(JSON.parse(shell.sent[0] as string)).toEqual({
      type: 'subscribe',
      channels: [
        { channelId: cid(1), lastSeq: null },
        { channelId: cid(2), lastSeq: null },
      ],
    });
    unread = 2;
    shell.emit(
      event('messageCreated', 'channel', SA, {
        channelId: cid(2),
        seq: 1,
        payload: {
          message: {
            id: uuid(9),
            channelId: cid(2),
            serverId: SA,
            seq: 1,
            author: { id: OTHER, displayName: 'Bob' },
            body: 'x',
            state: 'live',
            createdAt: at,
            editedAt: null,
            attachments: [],
          },
        },
      }),
    );
    await screen.findByRole('link', { name: /random.*2 unread|2 unread/ });
    shell.emit(event('serverDeleted', 'server', SA, { payload: { reason: 'deleted' } }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
    });
  });
});

describe('older pages', () => {
  it('load when the list is scrolled to the top', async () => {
    const msg = (seq: number) => ({
      id: uuid(seq),
      channelId: cid(1),
      serverId: SA,
      seq,
      author: { id: OTHER, displayName: 'Bob' },
      body: `m${String(seq)}`,
      state: 'live',
      createdAt: at,
      editedAt: null,
      attachments: [],
    });
    const { calls } = installApi({
      [`GET /api/channels/${cid(1)}/messages`]: () => page([msg(2)], 'older'),
      [`GET /api/channels/${cid(1)}/messages?cursor=older`]: () => page([msg(1)]),
    });
    render(<TimelineScreen channelId={cid(1)} userId={ME.id} role="member" />);
    await screen.findByText('m2');
    fireEvent.scroll(screen.getByRole('list', { name: 'Messages' }));
    await screen.findByText('m1');
    expect(calls.some((c) => c.key.endsWith('cursor=older'))).toBe(true);
  });
});
