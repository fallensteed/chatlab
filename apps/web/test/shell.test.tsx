import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announceListsStale } from '../src/realtime/lists-stale-signal';
import { AppShell } from '../src/app-shell';
import {
  defer,
  SA,
  SB,
  SNEW,
  cid,
  SERVER_A,
  SERVER_B,
  ME,
  channel,
  failure,
  installApi,
  json,
  openAt,
  page,
  stubIdleWebSocket,
} from './support';

beforeEach(() => {
  stubIdleWebSocket();
  openAt('/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderApp = async (): Promise<void> => {
  render(<AppShell />);
  await screen.findByText('Alice Example');
};

const base = {
  'GET /api/me': () => json(200, ME),
  'GET /api/servers': () => page([SERVER_A, SERVER_B]),
};
const channelsOf = (serverId: string, items: unknown[]) => ({
  [`GET /api/servers/${serverId}/channels`]: () => json(200, { items }),
});
const openServerMenu = async (): Promise<void> => {
  const trigger = await waitFor(() =>
    within(screen.getByRole('navigation', { name: 'Channels' })).getByRole('button', {
      name: 'Design Team',
    }),
  );
  fireEvent.click(trigger);
};
const rail = () => screen.getByRole('navigation', { name: 'Servers' });
const addServer = (action: string): void => {
  fireEvent.click(within(rail()).getByRole('button', { name: 'Add server' }));
  fireEvent.click(screen.getByRole('menuitem', { name: action }));
};

describe('server rail', () => {
  it('shows a loading region, then one button per server named by the server', async () => {
    const pending = defer<Response>();
    installApi({ ...base, 'GET /api/servers': () => pending.promise });
    await renderApp();
    expect(within(rail()).getByRole('status', { name: 'Loading servers' })).toBeTruthy();
    pending.resolve(page([SERVER_A, SERVER_B]));
    expect(await within(rail()).findByRole('button', { name: 'Design Team' })).toBeTruthy();
    expect(within(rail()).getByRole('button', { name: 'Book Club' })).toBeTruthy();
    expect(within(rail()).getByRole('button', { name: 'Add server' })).toBeTruthy();
  });

  it('follows every page of servers', async () => {
    const { calls } = installApi({
      ...base,
      'GET /api/servers': () => page([SERVER_A], 'next one'),
      'GET /api/servers?cursor=next%20one': () => page([SERVER_B]),
    });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Book Club' });
    expect(calls.map((call) => call.key)).toContain('GET /api/servers?cursor=next%20one');
  });

  it('shows an error with Retry that loads again', async () => {
    let attempts = 0;
    installApi({
      ...base,
      'GET /api/servers': () => (attempts++ === 0 ? failure(500, 'INTERNAL') : page([SERVER_A])),
    });
    await renderApp();
    const alert = await within(rail()).findByRole('alert');
    expect(alert.textContent).toContain('Your servers did not load.');
    expect(alert.textContent).toContain('req-1');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await within(rail()).findByRole('button', { name: 'Design Team' });
  });

  it('with no servers the main region says what to do and offers create and browse', async () => {
    installApi({ ...base, 'GET /api/servers': () => page([]) });
    await renderApp();
    expect(
      await screen.findByText('Join a server with an invite or browse the directory.'),
    ).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole('main')).getByRole('button', { name: 'Browse directory' }),
    );
    expect(screen.getByRole('dialog', { name: 'Server directory' })).toBeTruthy();
  });

  it('selects a server on click and shows its channels', async () => {
    installApi({ ...base, ...channelsOf(SB, [channel(cid(1), 'general')]) });
    await renderApp();
    fireEvent.click(await within(rail()).findByRole('button', { name: 'Book Club' }));
    await screen.findByRole('link', { name: 'general' });
    expect(window.location.pathname).toBe(`/s/${SB}/c/${cid(1)}`);
    expect(
      within(rail()).getByRole('button', { name: 'Book Club' }).getAttribute('aria-current'),
    ).toBe('page');
  });
});

describe('add server', () => {
  it('creates a server, adds it to the rail and selects it', async () => {
    const created = { id: SNEW, name: 'Fresh', visibility: 'public', myRole: 'owner' };
    let listed = [SERVER_A];
    const { calls } = installApi({
      ...base,
      'GET /api/servers': () => page(listed),
      'POST /api/servers': () => {
        listed = [SERVER_A, created];
        return json(201, created);
      },
      ...channelsOf(SNEW, []),
    });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Create a server');
    const submit = screen.getByRole('button', { name: 'Create server' });
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Server name' }), {
      target: { value: ' Fresh ' },
    });
    fireEvent.click(screen.getByRole('radio', { name: /Public/ }));
    fireEvent.click(submit);
    await within(rail()).findByRole('button', { name: 'Fresh' });
    expect(calls.find((call) => call.key === 'POST /api/servers')?.body).toEqual({
      name: 'Fresh',
      visibility: 'public',
    });
    expect(window.location.pathname).toBe(`/s/${SNEW}`);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a plain-words error in the create dialog and keeps it open', async () => {
    installApi({ ...base, 'POST /api/servers': () => failure(403, 'FORBIDDEN') });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Create a server');
    fireEvent.change(screen.getByRole('textbox', { name: 'Server name' }), {
      target: { value: 'X' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create server' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You cannot do that.');
    expect(screen.getByRole('dialog', { name: 'Create a server' })).toBeTruthy();
  });

  it('directory Join adds the server to the rail', async () => {
    let listed = [SERVER_A];
    installApi({
      ...base,
      'GET /api/servers': () => page(listed),
      'GET /api/directory': () => page([SERVER_B]),
      [`POST /api/servers/${SB}/join`]: () => {
        listed = [SERVER_A, SERVER_B];
        return json(200, { userId: ME.id, displayName: ME.displayName, role: 'member' });
      },
      ...channelsOf(SB, []),
    });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Browse directory');
    expect(screen.getByRole('status', { name: 'Loading the directory' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Join Book Club' }));
    await within(rail()).findByRole('button', { name: 'Book Club' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a BANNED answer shows "You cannot join this server"', async () => {
    installApi({
      ...base,
      'GET /api/directory': () => page([SERVER_B]),
      [`POST /api/servers/${SB}/join`]: () => failure(403, 'BANNED'),
    });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Browse directory');
    fireEvent.click(await screen.findByRole('button', { name: 'Join Book Club' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You cannot join this server');
  });

  it('directory shows an empty line and an error with Retry', async () => {
    let attempts = 0;
    installApi({
      ...base,
      'GET /api/directory': () => (attempts++ === 0 ? failure(500, 'INTERNAL') : page([])),
    });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Browse directory');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Retry' }));
    expect(await within(dialog).findByText(/No public servers yet/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('joins with a pasted invite link', async () => {
    const { calls } = installApi({
      ...base,
      'POST /api/invites/accept': () =>
        json(200, {
          server: SERVER_B,
          member: { userId: ME.id, displayName: 'A', role: 'member' },
        }),
      ...channelsOf(SB, []),
    });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Join with an invite');
    const join = screen.getByRole('button', { name: 'Join server' });
    expect(join.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Invite link or code' }), {
      target: { value: 'https://chat.example/invite#code=abc123' },
    });
    fireEvent.click(join);
    await waitFor(() => {
      expect(window.location.pathname).toBe(`/s/${SB}`);
    });
    expect(calls.find((call) => call.key === 'POST /api/invites/accept')?.body).toEqual({
      code: 'abc123',
    });
  });

  it('an invalid invite code shows the expired-or-revoked text', async () => {
    installApi({ ...base, 'POST /api/invites/accept': () => failure(400, 'INVITE_INVALID') });
    await renderApp();
    await within(rail()).findByRole('button', { name: 'Design Team' });
    addServer('Join with an invite');
    fireEvent.change(screen.getByRole('textbox', { name: 'Invite link or code' }), {
      target: { value: 'zzz' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Join server' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This invite has expired or was revoked. Ask for a new one',
    );
  });
});

describe('channel list', () => {
  const channels = [
    channel(cid(1), 'general', { unreadCount: 3 }),
    channel(cid(2), 'design-review', { visibility: 'private' }),
    channel(cid(3), 'random', { unreadCount: 150 }),
  ];

  it('lists channels in order with the lock text, unread counts and the selected row', async () => {
    installApi({ ...base, ...channelsOf(SA, channels) });
    openAt(`/s/${SA}/c/${cid(2)}`);
    await renderApp();
    const list = await screen.findByRole('list', { name: 'Channel list' });
    const links = within(list).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      '#general3 unread',
      'Private channeldesign-review',
      '#random99+ unread',
    ]);
    expect(within(list).getByRole('link', { name: /Private channel design-review/ })).toBeTruthy();
    expect(links[1]?.getAttribute('aria-current')).toBe('page');
    expect(links[0]?.getAttribute('aria-current')).toBeNull();
  });

  it('opens the first channel when the address has none and navigates on click', async () => {
    installApi({ ...base, ...channelsOf(SA, channels) });
    openAt(`/s/${SA}`);
    await renderApp();
    await screen.findByRole('list', { name: 'Channel list' });
    await waitFor(() => {
      expect(window.location.pathname).toBe(`/s/${SA}/c/${cid(1)}`);
    });
    fireEvent.click(screen.getByRole('link', { name: /random/ }));
    expect(window.location.pathname).toBe(`/s/${SA}/c/${cid(3)}`);
  });

  it('hides Add channel from a member and shows an empty line', async () => {
    installApi({ ...base, ...channelsOf(SB, []) });
    openAt(`/s/${SB}`);
    await renderApp();
    expect(await screen.findByText('No channels yet. An admin will add some.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add channel' })).toBeNull();
  });

  it('shows a loading region while channels load', async () => {
    installApi({
      ...base,
      [`GET /api/servers/${SA}/channels`]: () => new Promise<Response>(() => undefined),
    });
    openAt(`/s/${SA}`);
    await renderApp();
    expect(await screen.findByRole('status', { name: 'Loading channels' })).toBeTruthy();
  });

  it('shows an error with Retry that loads the channels again', async () => {
    let attempts = 0;
    installApi({
      ...base,
      [`GET /api/servers/${SA}/channels`]: () =>
        attempts++ === 0
          ? failure(500, 'INTERNAL')
          : json(200, { items: [channel(cid(1), 'general')] }),
    });
    openAt(`/s/${SA}`);
    await renderApp();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    expect(await screen.findByRole('link', { name: /general/ })).toBeTruthy();
  });

  it('owner creates a private channel and it is selected', async () => {
    let items = [channel(cid(1), 'general')];
    const { calls } = installApi({
      ...base,
      [`GET /api/servers/${SA}/channels`]: () => json(200, { items }),
      [`POST /api/servers/${SA}/channels`]: () => {
        const created = channel(cid(9), 'secret', { visibility: 'private' });
        items = [...items, created];
        return json(201, created);
      },
    });
    openAt(`/s/${SA}/c/${cid(1)}`);
    await renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Add channel' }));
    expect(screen.getByRole('button', { name: 'Create channel' }).hasAttribute('disabled')).toBe(
      true,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'secret' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Topic' }), {
      target: { value: ' hush ' },
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Only people I add' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create channel' }));
    await screen.findByRole('link', { name: /Private channel secret/ });
    expect(calls.find((call) => call.key === `POST /api/servers/${SA}/channels`)?.body).toEqual({
      name: 'secret',
      topic: 'hush',
      visibility: 'private',
    });
    expect(window.location.pathname).toBe(`/s/${SA}/c/${cid(9)}`);
  });

  it('a taken channel name shows the shared-names text', async () => {
    installApi({
      ...base,
      ...channelsOf(SA, [channel(cid(1), 'general')]),
      [`POST /api/servers/${SA}/channels`]: () => failure(409, 'CONFLICT'),
    });
    openAt(`/s/${SA}/c/${cid(1)}`);
    await renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Add channel' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'general' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create channel' }));
    expect((await screen.findByRole('alert')).textContent).toContain('names are shared');
  });

  it('the empty state offers the first channel to an owner', async () => {
    installApi({ ...base, ...channelsOf(SA, []) });
    openAt(`/s/${SA}`);
    await renderApp();
    const main = await screen.findByText('No channels yet.');
    fireEvent.click(
      within(main.parentElement as HTMLElement).getByRole('button', {
        name: 'Create the first channel',
      }),
    );
    expect(screen.getByRole('dialog', { name: 'Add channel' })).toBeTruthy();
  });
});

describe('server header menu', () => {
  const open = async (path: string, role: string) => {
    installApi({
      ...base,
      'GET /api/servers': () => page([{ ...SERVER_A, myRole: role }]),
      ...channelsOf(SA, [channel(cid(1), 'general')]),
      [`POST /api/servers/${SA}/invites`]: () =>
        json(201, {
          id: cid(5),
          codeHint: 'abc',
          state: 'active',
          uses: 0,
          maxUses: null,
          expiresAt: '2026-12-20T00:00:00.000Z',
          createdBy: ME.id,
          code: 'secretcode',
        }),
    });
    openAt(path);
    await renderApp();
    await openServerMenu();
  };
  const items = () => screen.getAllByRole('menuitem').map((item) => item.textContent);

  it.each([
    ['owner', ['Server settings', 'Invite people', 'Leave server']],
    ['admin', ['Server settings', 'Invite people', 'Leave server']],
    ['moderator', ['Server settings', 'Invite people', 'Leave server']],
    ['member', ['Leave server']],
  ])('%s sees %j', async (role, expected) => {
    await open(`/s/${SA}/c/${cid(1)}`, role);
    expect(items()).toEqual(expected);
  });

  it('Server settings opens the settings route', async () => {
    await open(`/s/${SA}/c/${cid(1)}`, 'owner');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Server settings' }));
    expect(window.location.pathname).toBe(`/s/${SA}/settings`);
    expect(await screen.findByRole('heading', { name: 'Server settings' })).toBeTruthy();
    expect(window.location.pathname).toBe(`/s/${SA}/settings`);
  });

  it('the invite dialog shows the link once and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await open(`/s/${SA}/c/${cid(1)}`, 'moderator');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Invite people' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create invite link' }));
    const field = await screen.findByRole('textbox', { name: 'Invite link' });
    expect((field as HTMLInputElement).value).toBe(
      `${window.location.origin}/invite#code=secretcode`,
    );
    expect(screen.getByText(/shown only now/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText('Link copied')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith((field as HTMLInputElement).value);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await openServerMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Invite people' }));
    expect(screen.queryByRole('textbox', { name: 'Invite link' })).toBeNull();
    expect(document.body.textContent).not.toContain('secretcode');
  });

  it('tells the person when copying does not work', async () => {
    vi.stubGlobal('navigator', {});
    await open(`/s/${SA}/c/${cid(1)}`, 'owner');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Invite people' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create invite link' }));
    await screen.findByRole('textbox', { name: 'Invite link' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText(/Copy did not work/)).toBeTruthy();
  });

  it('shows an invite error in the dialog', async () => {
    await open(`/s/${SA}/c/${cid(1)}`, 'owner');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(failure(429, 'RATE_LIMITED')));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Invite people' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create invite link' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Too many tries');
  });
});

describe('leave server', () => {
  const openLeave = async (answer: () => Response) => {
    installApi({
      ...base,
      ...channelsOf(SA, [channel(cid(1), 'general')]),
      [`DELETE /api/servers/${SA}/members/me`]: answer,
    });
    openAt(`/s/${SA}/c/${cid(1)}`);
    await renderApp();
    await openServerMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Leave server' }));
  };

  it('as the only owner shows "Choose another owner first"', async () => {
    await openLeave(() => failure(409, 'LAST_OWNER'));
    fireEvent.click(screen.getByRole('button', { name: 'Leave server' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Choose another owner first');
  });

  it('leaves, refetches the servers and returns to the start', async () => {
    await openLeave(() => new Response(null, { status: 204 }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave server' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('losing access', () => {
  it('says so and returns to the start when the server is not in the list', async () => {
    installApi({ ...base, 'GET /api/servers': () => page([SERVER_B]) });
    openAt('/s/gone');
    await renderApp();
    expect(await screen.findByText('You no longer have access to this server')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to your servers' }));
    expect(window.location.pathname).toBe('/');
    expect(await screen.findByText('Select a channel to start.')).toBeTruthy();
  });

  it('asks to choose a server while none is selected', async () => {
    installApi(base);
    await renderApp();
    expect(await screen.findByText('Choose a server to see its channels.')).toBeTruthy();
  });
});

describe('live unread badges', () => {
  it('refetches the channel list when read state changes elsewhere', async () => {
    let unread = 3;
    installApi({
      ...base,
      [`GET /api/servers/${SA}/channels`]: () =>
        json(200, { items: [channel(cid(1), 'general', { unreadCount: unread })] }),
    });
    openAt(`/s/${SA}/c/${cid(1)}`);
    await renderApp();
    await screen.findByRole('link', { name: /3 unread/ });
    unread = 0;
    act(() => {
      announceListsStale();
    });
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /3 unread/ })).toBeNull();
    });
  });
});
