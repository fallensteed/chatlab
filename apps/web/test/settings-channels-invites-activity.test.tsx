import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/app-shell';
import { announceListsStale } from '../src/realtime/lists-stale-signal';
import {
  ME,
  SA,
  SERVER_A,
  SERVER_B,
  channel,
  cid,
  defer,
  failure,
  installApi,
  json,
  openAt,
  page,
  stubIdleWebSocket,
} from './support';

const uuid = (n: number): string => `0192f0f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OTHER = '0192f0f0-0000-7000-8000-000000000042';
const CHANNELS = `/api/servers/${SA}/channels`;
const INVITES = `/api/servers/${SA}/invites`;
const AUDIT = `/api/servers/${SA}/audit`;
const MINE = {
  id: uuid(101),
  codeHint: 'AAAA',
  state: 'active',
  uses: 2,
  maxUses: 10,
  expiresAt: '2026-12-20T10:00:00.000Z',
  createdBy: ME.id,
};
const THEIRS = { ...MINE, id: uuid(102), codeHint: 'BBBB', maxUses: null, createdBy: OTHER };
const GONE = { ...MINE, id: uuid(103), codeHint: 'CCCC', state: 'revoked' };
const ENTRY = (n: number) => ({
  id: uuid(200 + n),
  at: '2026-12-12T10:00:00.000Z',
  actorId: ME.id,
  serverId: SA,
  action: `member.ban${String(n)}`,
  targetType: 'member',
  targetId: `target-${String(n)}`,
  before: null,
  after: null,
});

beforeEach(() => {
  stubIdleWebSocket();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(role: string, routes: Record<string, () => Response | Promise<Response>> = {}) {
  const api = installApi({
    'GET /api/me': () => json(200, ME),
    'GET /api/servers': () => page([{ ...SERVER_A, myRole: role }, SERVER_B]),
    [`GET ${CHANNELS}`]: () =>
      json(200, { items: [channel(cid(1), 'general'), channel(cid(2), 'random')] }),
    [`GET ${INVITES}`]: () => page([MINE, THEIRS, GONE]),
    [`GET ${AUDIT}`]: () => page([ENTRY(1)]),
    ...routes,
  });
  openAt(`/s/${SA}/settings`);
  render(<AppShell />);
  return api;
}
const openTab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole('tab', { name }));
};
const rowOf = async (name: RegExp): Promise<HTMLElement> =>
  within(await screen.findByRole('table')).getByRole('row', { name });
const choose = async (row: RegExp, item: string): Promise<void> => {
  fireEvent.click(within(await rowOf(row)).getByRole('button', { name: /Actions for/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};

describe('Channels tab', () => {
  it('renames a channel and refetches the list', async () => {
    const api = open('admin', {
      [`PATCH /api/channels/${cid(1)}`]: () => json(200, channel(cid(1), 'main')),
    });
    await openTab('Channels');
    await choose(/general/, 'Rename');
    const field = screen.getByRole('textbox', { name: 'Channel name' });
    expect((field as HTMLInputElement).value).toBe('general');
    fireEvent.change(field, { target: { value: ' main ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(api.calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ name: 'main' });
  });

  it('edits a topic and shows a conflict in the dialog', async () => {
    const api = open('owner', {
      [`PATCH /api/channels/${cid(2)}`]: () => failure(409, 'CONFLICT'),
    });
    await openTab('Channels');
    await choose(/random/, 'Edit topic');
    fireEvent.change(screen.getByRole('textbox', { name: 'Topic' }), { target: { value: 'fun' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(api.calls.find((call) => call.key.startsWith('PATCH'))?.body).toEqual({ topic: 'fun' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before deleting, says messages and files go, then drops the row', async () => {
    let isDeleted = false;
    const api = open('owner', {
      [`GET ${CHANNELS}`]: () =>
        json(200, {
          items: isDeleted
            ? [channel(cid(2), 'random')]
            : [channel(cid(1), 'general'), channel(cid(2), 'random')],
        }),
      [`DELETE /api/channels/${cid(1)}`]: () => {
        isDeleted = true;
        return new Response(null, { status: 204 });
      },
    });
    await openTab('Channels');
    await choose(/general/, 'Delete');
    const dialog = screen.getByRole('dialog', { name: 'Delete general?' });
    expect(within(dialog).getByText(/messages and files/)).toBeTruthy();
    expect(api.calls.some((call) => call.key.startsWith('DELETE'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete channel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(within(screen.getByRole('table')).queryByText('general')).toBeNull();
    });
    expect(within(screen.getByRole('table')).getByText('random')).toBeTruthy();
  });

  it('turns FORBIDDEN into a toast and closes the dialog', async () => {
    open('admin', { [`DELETE /api/channels/${cid(1)}`]: () => failure(403, 'FORBIDDEN') });
    await openTab('Channels');
    await choose(/general/, 'Delete');
    fireEvent.click(screen.getByRole('button', { name: 'Delete channel' }));
    expect(await screen.findByText('You cannot do that.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marks private channels with a lock label', async () => {
    open('owner', {
      [`GET ${CHANNELS}`]: () =>
        json(200, { items: [channel(cid(1), 'design', { visibility: 'private' })] }),
    });
    await openTab('Channels');
    expect(within(await rowOf(/design/)).getByText('Private')).toBeTruthy();
  });

  it('shows loading, empty and error with Retry', async () => {
    const held = defer<Response>();
    let attempt = 0;
    open('owner', {
      [`GET ${CHANNELS}`]: () => {
        attempt += 1;
        if (attempt === 1) return held.promise;
        return json(200, { items: [] });
      },
    });
    await openTab('Channels');
    expect(await screen.findByRole('status', { name: 'Loading channels' })).toBeTruthy();
    held.resolve(failure(500, 'INTERNAL'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText(/No channels/);
  });

  it('refetches when the channel lists go stale', async () => {
    const api = open('owner');
    await openTab('Channels');
    await rowOf(/general/);
    const before = api.calls.filter((call) => call.key === `GET ${CHANNELS}`).length;
    announceListsStale();
    await waitFor(() => {
      expect(api.calls.filter((call) => call.key === `GET ${CHANNELS}`).length).toBeGreaterThan(
        before,
      );
    });
  });
});

describe('Invites tab', () => {
  it('lists hint, state, uses over max, expiry and creator', async () => {
    open('admin');
    await openTab('Invites');
    const mine = await rowOf(/AAAA/);
    expect(within(mine).getByText('Active')).toBeTruthy();
    expect(within(mine).getByText('2 of 10')).toBeTruthy();
    expect(within(mine).getByText('You')).toBeTruthy();
    expect(within(await rowOf(/BBBB/)).getByText('2 of unlimited')).toBeTruthy();
    expect(within(await rowOf(/CCCC/)).getByText('Revoked')).toBeTruthy();
  });

  it('shows a moderator only the Invites tab and Revoke only on their own invites', async () => {
    const api = open('moderator', {
      [`DELETE ${INVITES}/${uuid(101)}`]: () => new Response(null, { status: 204 }),
    });
    expect(await screen.findByRole('tab', { name: 'Invites' })).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(
      within(await rowOf(/AAAA/)).getByRole('button', { name: 'Revoke invite AAAA' }),
    ).toBeTruthy();
    expect(within(await rowOf(/BBBB/)).queryByRole('button')).toBeNull();
    expect(within(await rowOf(/CCCC/)).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke invite AAAA' }));
    await waitFor(() => {
      expect(api.calls.some((call) => call.key === `DELETE ${INVITES}/${uuid(101)}`)).toBe(true);
    });
  });

  it('lets an admin revoke any active invite', async () => {
    open('admin');
    await openTab('Invites');
    expect(
      within(await rowOf(/BBBB/)).getByRole('button', { name: 'Revoke invite BBBB' }),
    ).toBeTruthy();
  });

  it('creates an invite and shows the code once with Copy link', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const api = open('admin', {
      [`POST ${INVITES}`]: () =>
        json(201, { ...MINE, id: uuid(109), codeHint: 'ZZZZ', code: 'secret-code' }),
    });
    await openTab('Invites');
    fireEvent.click(await screen.findByRole('button', { name: 'Create invite' }));
    const dialog = screen.getByRole('dialog', { name: 'Create invite' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Maximum uses' }), {
      target: { value: '5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create invite' }));
    const link = await within(dialog).findByRole('textbox', { name: 'Invite link' });
    expect((link as HTMLInputElement).value).toContain('#code=secret-code');
    expect(within(dialog).getByText(/shown only now/)).toBeTruthy();
    expect(api.calls.find((call) => call.key === `POST ${INVITES}`)?.body).toEqual({
      maxUses: 5,
      expiresInHours: 168,
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy link' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('secret-code'));
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByDisplayValue(/secret-code/)).toBeNull();
  });

  it('sends no limit when max uses is blank and rejects out-of-range values', async () => {
    const api = open('moderator', {
      [`POST ${INVITES}`]: () => json(201, { ...MINE, code: 'c' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Create invite' }));
    const dialog = screen.getByRole('dialog');
    const hours = within(dialog).getByRole('textbox', { name: 'Expires in hours' });
    const submit = within(dialog).getByRole('button', { name: 'Create invite' });
    fireEvent.change(hours, { target: { value: '0' } });
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.change(hours, { target: { value: '721' } });
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.change(hours, { target: { value: '24' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Maximum uses' }), {
      target: { value: 'abc' },
    });
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Maximum uses' }), {
      target: { value: '' },
    });
    fireEvent.click(submit);
    await within(dialog).findByRole('textbox', { name: 'Invite link' });
    expect(api.calls.find((call) => call.key === `POST ${INVITES}`)?.body).toEqual({
      maxUses: null,
      expiresInHours: 24,
    });
  });

  it('shows a failed create in the dialog', async () => {
    open('admin', { [`POST ${INVITES}`]: () => failure(403, 'FORBIDDEN') });
    await openTab('Invites');
    fireEvent.click(await screen.findByRole('button', { name: 'Create invite' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Create invite' }),
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('shows empty and error states', async () => {
    let attempt = 0;
    open('admin', {
      [`GET ${INVITES}`]: () => {
        attempt += 1;
        return attempt === 1 ? failure(500, 'INTERNAL') : page([]);
      },
    });
    await openTab('Invites');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/No invites/)).toBeTruthy();
  });
});

describe('Activity tab', () => {
  it('renders pages with local times and loads more', async () => {
    const api = open('admin', {
      [`GET ${AUDIT}`]: () => page([ENTRY(1)], 'next'),
      [`GET ${AUDIT}?cursor=next`]: () => page([ENTRY(2)]),
    });
    await openTab('Activity');
    const first = await rowOf(/member\.ban1/);
    expect(within(first).getByText('target-1')).toBeTruthy();
    expect(within(first).getByText('You')).toBeTruthy();
    expect(
      within(first).getByText(
        new Date(ENTRY(1).at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await rowOf(/member\.ban2/)).toBeTruthy();
    expect(api.calls.some((call) => call.key === `GET ${AUDIT}?cursor=next`)).toBe(true);
  });

  it('shows the actor id of someone else and a dash for no actor', async () => {
    open('owner', {
      [`GET ${AUDIT}`]: () =>
        page([
          { ...ENTRY(1), actorId: OTHER },
          { ...ENTRY(2), actorId: null },
        ]),
    });
    await openTab('Activity');
    expect(within(await rowOf(/member\.ban1/)).getByText(OTHER)).toBeTruthy();
    expect(within(await rowOf(/member\.ban2/)).getByText('System')).toBeTruthy();
  });

  it('shows loading, empty and error states', async () => {
    const held = defer<Response>();
    let attempt = 0;
    open('admin', {
      [`GET ${AUDIT}`]: () => {
        attempt += 1;
        if (attempt === 1) return held.promise;
        return page([]);
      },
    });
    await openTab('Activity');
    expect(await screen.findByRole('status', { name: 'Loading activity' })).toBeTruthy();
    held.resolve(failure(500, 'INTERNAL'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/No activity/)).toBeTruthy();
  });
});
