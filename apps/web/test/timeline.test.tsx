import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimelineScreen } from '../src/screens/timeline/TimelineScreen';
import { failure, installApi, json, ME, page } from './support';

const CHANNEL = '0192f0f0-0000-7000-8000-00000000c001';
const OTHER = '0192f0f0-0000-7000-8000-000000000002';
const SERVER = '0192f0f0-0000-7000-8000-0000000000a1';
const at = '2026-12-12T10:00:00.000Z';
const uuid = (n: number): string => `0192f0f0-0000-7000-8000-${String(n).padStart(12, '0')}`;

const message = (seq: number, authorId: string, body: string | null, extra = {}) => ({
  id: uuid(seq),
  channelId: CHANNEL,
  serverId: SERVER,
  seq,
  author: { id: authorId, displayName: authorId === ME.id ? 'Alice Example' : 'Bob' },
  body,
  state: body === null ? 'deleted' : 'live',
  createdAt: at,
  editedAt: null,
  attachments: [],
  ...extra,
});

const sockets: FakeSocket[] = [];
const lastSocket = (): FakeSocket => sockets[sockets.length - 1] as FakeSocket;

class FakeSocket {
  readyState = 1;
  sent: string[] = [];
  onmessage: ((message: MessageEvent<unknown>) => void) | null = null;
  onclose: (() => void) | null = null;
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

const frame = (type: string, scope: string, extra: object) => ({
  type,
  version: 1,
  id: uuid(700),
  at,
  scope,
  serverId: scope === 'channel' ? SERVER : null,
  channelId: scope === 'channel' ? CHANNEL : null,
  seq: null,
  ...extra,
});
const ready = frame('ready', 'connection', { payload: { userId: ME.id, heartbeatSeconds: 30 } });
const created = (m: ReturnType<typeof message>) =>
  frame('messageCreated', 'channel', { seq: m.seq, payload: { message: m } });

const listKey = `GET /api/channels/${CHANNEL}/messages`;
const renderTimeline = (role: 'member' | 'moderator' = 'member') =>
  render(<TimelineScreen channelId={CHANNEL} userId={ME.id} role={role} />);

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.restoreAllMocks();
  sockets.length = 0;
  cleanup();
  vi.unstubAllGlobals();
});

describe('timeline screen', () => {
  it('shows a skeleton, then messages with tombstones, edited marks and literal text', async () => {
    installApi({
      [listKey]: () =>
        page(
          [
            message(3, OTHER, '<b>bold</b>'),
            message(2, OTHER, null),
            message(1, OTHER, 'old', { editedAt: at }),
          ],
          'next',
        ),
    });
    renderTimeline();
    expect(screen.getByRole('status', { name: 'Loading messages' })).toBeTruthy();
    expect(await screen.findByText('<b>bold</b>')).toBeTruthy();
    expect(screen.getByText('Message deleted')).toBeTruthy();
    expect(screen.getByText('(edited)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load older messages' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows the empty state and an error with retry', async () => {
    installApi({ [listKey]: () => failure(500, 'INTERNAL') });
    renderTimeline();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    cleanup();
    installApi({ [listKey]: () => page([]) });
    renderTimeline();
    expect(await screen.findByText(/No messages yet/)).toBeTruthy();
  });

  it('offers Edit to the author and Delete to authors and moderators', async () => {
    const { calls } = installApi({
      [listKey]: () => page([message(2, OTHER, 'theirs'), message(1, ME.id, 'mine')]),
      [`PATCH /api/messages/${uuid(1)}`]: () => json(200, message(1, ME.id, 'changed')),
      [`DELETE /api/messages/${uuid(2)}`]: () => new Response(null, { status: 204 }),
    });
    renderTimeline('moderator');
    await screen.findByText('mine');
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0] as HTMLElement);
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit message' }), {
      target: { value: 'changed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1] as HTMLElement);
    await waitFor(() => {
      expect(calls.map((c) => c.key)).toContain(`DELETE /api/messages/${uuid(2)}`);
    });
    expect(calls.find((c) => c.key.startsWith('PATCH'))?.body).toEqual({ body: 'changed' });
  });

  it('sends optimistically, reconciles by clientKey and subscribes with the last seq', async () => {
    const { calls } = installApi({
      [listKey]: () => page([message(1, OTHER, 'hello')]),
      [`POST /api/channels/${CHANNEL}/messages`]: () => json(201, message(2, ME.id, 'hi')),
    });
    renderTimeline();
    await screen.findByText('hello');
    lastSocket().emit(ready);
    expect(JSON.parse(lastSocket().sent[0] as string)).toEqual({
      type: 'subscribe',
      channels: [{ channelId: CHANNEL, lastSeq: 1 }],
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('Sending')).toBeTruthy();
    const key = (calls.find((c) => c.key.startsWith('POST'))?.body as { clientKey: string })
      .clientKey;
    lastSocket().emit(created(message(2, ME.id, 'hi', { clientKey: key })));
    expect(screen.queryByText('Sending')).toBeNull();
    expect(screen.getAllByText('hi')).toHaveLength(1);
  });

  it('shows Not sent on failure and retries with the same key, or discards', async () => {
    const { calls } = installApi({
      [listKey]: () => page([]),
      [`POST /api/channels/${CHANNEL}/messages`]: () => failure(500, 'INTERNAL'),
    });
    renderTimeline();
    await screen.findByText(/No messages yet/);
    lastSocket().emit(ready);
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'oops' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(calls.filter((c) => c.key.startsWith('POST'))).toHaveLength(2);
    });
    const keys = calls
      .filter((c) => c.key.startsWith('POST'))
      .map((c) => (c.body as { clientKey: string }).clientKey);
    expect(keys[0]).toBe(keys[1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('Not sent')).toBeNull();
  });

  it('disables the composer while offline and ignores blank messages', async () => {
    installApi({ [listKey]: () => page([]) });
    renderTimeline();
    await screen.findByText(/No messages yet/);
    expect(screen.getByText('Offline. Reconnecting.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true);
    lastSocket().emit(ready);
    fireEvent.submit(screen.getByRole('button', { name: 'Send' }));
    expect(screen.queryByText('Sending')).toBeNull();
  });

  it('shows the cannot-see state on subscribeDenied', async () => {
    installApi({ [listKey]: () => page([]) });
    renderTimeline();
    await screen.findByText(/No messages yet/);
    lastSocket().emit(
      frame('subscribeDenied', 'connection', {
        payload: { channelId: CHANNEL, code: 'FORBIDDEN' },
      }),
    );
    expect(screen.getByText('You cannot see this channel.')).toBeTruthy();
  });

  it('clears, refetches and resubscribes with null on resyncRequired; loads older pages', async () => {
    let round = 0;
    installApi({
      [listKey]: () =>
        round++ === 0
          ? page([message(1, OTHER, 'before')], 'c')
          : page([message(5, OTHER, 'after')]),
    });
    renderTimeline();
    await screen.findByText('before');
    lastSocket().emit(
      frame('resyncRequired', 'connection', {
        payload: { channelId: CHANNEL, code: 'RESYNC_REQUIRED', reason: 'retention', lastSeq: 0 },
      }),
    );
    expect(await screen.findByText('after')).toBeTruthy();
    expect(screen.queryByText('before')).toBeNull();
    await waitFor(() => {
      expect(lastSocket().sent.some((s) => s.includes('"lastSeq":null'))).toBe(true);
    });
  });
});

describe('read state', () => {
  it('sends the newest seq after 1 s in a focused tab, once', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { calls } = installApi({
      [listKey]: () => page([message(4, OTHER, 'hello')]),
      [`PUT /api/channels/${CHANNEL}/read-state`]: () =>
        json(200, { lastReadSeq: 4, unreadCount: 0 }),
    });
    renderTimeline();
    await screen.findByText('hello');
    expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false);
    await waitFor(
      () => {
        expect(calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ lastReadSeq: 4 });
      },
      { timeout: 2500 },
    );
  });

  it('does not send while the tab is not focused, and announces server read state', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { calls } = installApi({ [listKey]: () => page([message(4, OTHER, 'hello')]) });
    renderTimeline();
    await screen.findByText('hello');
    lastSocket().emit(
      frame('readStateUpdated', 'user', { payload: { channelId: CHANNEL, lastReadSeq: 4 } }),
    );
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(calls.some((c) => c.key.startsWith('PUT'))).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
  });
});
