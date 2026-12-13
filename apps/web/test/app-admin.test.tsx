import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/app-shell';
import {
  ME,
  SA,
  SERVER_A,
  defer,
  failure,
  installApi,
  json,
  openAt,
  page,
  stubIdleWebSocket,
} from './support';

const OTHER = '0192f0f0-0000-7000-8000-000000000042';
const ADMIN_ME = { ...ME, isAppAdmin: true };
const USERS = '/api/admin/users';
const SERVERS = '/api/admin/servers';
const SETTINGS = '/api/admin/settings';
const AUDIT = '/api/admin/audit';
const user = (id: string, displayName: string, status = 'active') => ({
  id,
  displayName,
  email: `${displayName.toLowerCase()}@example.test`,
  status,
  isAppAdmin: id === ME.id,
});
const ENTRY = {
  id: '0192f0f0-0000-7000-8000-000000000201',
  at: '2026-12-12T10:00:00.000Z',
  actorId: ME.id,
  serverId: null,
  action: 'app.user.disable',
  targetType: 'user',
  targetId: 'target-1',
  before: null,
  after: null,
};
const APP_SERVER = { ...SERVER_A, status: 'active', memberCount: 7 };

beforeEach(() => {
  stubIdleWebSocket();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(me: typeof ME, routes: Record<string, () => Response | Promise<Response>> = {}) {
  const api = installApi({
    'GET /api/me': () => json(200, me),
    'GET /api/servers': () => page([SERVER_A]),
    [`GET ${USERS}`]: () => page([user(ME.id, 'Alice'), user(OTHER, 'Bob')]),
    [`GET ${SERVERS}`]: () => page([APP_SERVER]),
    [`GET ${SETTINGS}`]: () => json(200, { serverCreation: 'everyone' }),
    [`GET ${AUDIT}`]: () => page([ENTRY]),
    ...routes,
  });
  openAt('/admin');
  render(<AppShell />);
  return api;
}
const openTab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole('tab', { name }));
};
const rowOf = async (name: RegExp): Promise<HTMLElement> =>
  within(await screen.findByRole('table')).getByRole('row', { name });

describe('access', () => {
  it('shows NoPermission and no menu entry to a non-admin', async () => {
    open(ME);
    expect(await screen.findByText('This area is for app admins')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Account menu' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Users' })).toBeNull();
  });

  it('lists the admin entry in the account menu and opens the screen', async () => {
    open(ADMIN_ME);
    fireEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    expect(screen.getByRole('menuitem', { name: 'App admin' })).toBeTruthy();
    expect(await screen.findByRole('tab', { name: 'Users' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Users',
      'Servers',
      'Settings',
      'Activity',
    ]);
  });

  it('navigates to /admin from the menu entry', async () => {
    open(ADMIN_ME);
    openAt('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'App admin' }));
    expect(window.location.pathname).toBe('/admin');
  });
});

describe('Users tab', () => {
  it('confirms before disabling and then shows the row as disabled', async () => {
    let bob = user(OTHER, 'Bob');
    const api = open(ADMIN_ME, {
      [`GET ${USERS}`]: () => page([user(ME.id, 'Alice'), bob]),
      [`POST ${USERS}/${OTHER}/disable`]: () => {
        bob = user(OTHER, 'Bob', 'disabled');
        return new Response(null, { status: 204 });
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Disable Bob' }));
    expect(screen.getByText(/signs the person out everywhere/)).toBeTruthy();
    expect(api.calls.some((call) => call.key.startsWith('POST'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Disable user' }));
    await waitFor(async () => {
      expect(within(await rowOf(/Bob/)).getByText('Disabled')).toBeTruthy();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(await rowOf(/Bob/)).getByRole('button', { name: 'Enable Bob' })).toBeTruthy();
  });

  it('gives the own row no Disable button', async () => {
    open(ADMIN_ME);
    await screen.findByRole('table');
    const own = await rowOf(/Alice/);
    expect(within(own).queryByRole('button')).toBeNull();
    expect(within(own).getByText('App admin')).toBeTruthy();
  });

  it('enables a disabled person without asking', async () => {
    const api = open(ADMIN_ME, {
      [`GET ${USERS}`]: () => page([user(ME.id, 'Alice'), user(OTHER, 'Bob', 'disabled')]),
      [`POST ${USERS}/${OTHER}/enable`]: () => new Response(null, { status: 204 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Enable Bob' }));
    await waitFor(() => {
      expect(api.calls.some((call) => call.key === `POST ${USERS}/${OTHER}/enable`)).toBe(true);
    });
  });

  it('says to ask another admin when the server answers FORBIDDEN', async () => {
    open(ADMIN_ME, { [`POST ${USERS}/${OTHER}/disable`]: () => failure(403, 'FORBIDDEN') });
    fireEvent.click(await screen.findByRole('button', { name: 'Disable Bob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disable user' }));
    expect(await screen.findByText('Ask another app admin')).toBeTruthy();
  });

  it('shows a skeleton while loading', async () => {
    const held = defer<Response>();
    open(ADMIN_ME, { [`GET ${USERS}`]: () => held.promise });
    expect(await screen.findByLabelText('Loading users')).toBeTruthy();
  });

  it('shows an error and Retry refetches', async () => {
    let calls = 0;
    open(ADMIN_ME, {
      [`GET ${USERS}`]: () => {
        calls += 1;
        return calls === 1 ? failure(500, 'INTERNAL') : page([user(ME.id, 'Alice')]);
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await rowOf(/Alice/)).toBeTruthy();
  });
});

describe('Servers tab', () => {
  it('lists name, status and member count', async () => {
    open(ADMIN_ME);
    await openTab('Servers');
    const row = await rowOf(/Design Team/);
    expect(within(row).getByText('Active')).toBeTruthy();
    expect(within(row).getByText('7')).toBeTruthy();
  });

  it('disables and enables a server', async () => {
    let status = 'active';
    const api = open(ADMIN_ME, {
      [`GET ${SERVERS}`]: () => page([{ ...APP_SERVER, status }]),
      [`POST ${SERVERS}/${SA}/disable`]: () => {
        status = 'disabled';
        return new Response(null, { status: 204 });
      },
      [`POST ${SERVERS}/${SA}/enable`]: () => new Response(null, { status: 204 }),
    });
    await openTab('Servers');
    fireEvent.click(await screen.findByRole('button', { name: 'Disable Design Team' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disable server' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Enable Design Team' }));
    await waitFor(() => {
      expect(api.calls.some((call) => call.key === `POST ${SERVERS}/${SA}/enable`)).toBe(true);
    });
  });

  it('deletes only after the server name is typed', async () => {
    let isDeleted = false;
    const api = open(ADMIN_ME, {
      [`GET ${SERVERS}`]: () => page(isDeleted ? [] : [APP_SERVER]),
      [`DELETE ${SERVERS}/${SA}`]: () => {
        isDeleted = true;
        return new Response(null, { status: 204 });
      },
    });
    await openTab('Servers');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Design Team' }));
    const confirm = screen.getByRole('button', { name: 'Delete server' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Type the server name' }), {
      target: { value: 'Design Team' },
    });
    fireEvent.click(confirm);
    expect(await screen.findByText(/No servers/)).toBeTruthy();
    expect(api.calls.some((call) => call.key === `DELETE ${SERVERS}/${SA}`)).toBe(true);
  });

  it('shows loading, empty and error states', async () => {
    const held = defer<Response>();
    open(ADMIN_ME, { [`GET ${SERVERS}`]: () => held.promise });
    await openTab('Servers');
    expect(await screen.findByLabelText('Loading servers')).toBeTruthy();
    held.resolve(page([]));
    expect(await screen.findByText(/No servers/)).toBeTruthy();
  });

  it('shows an error with Retry', async () => {
    open(ADMIN_ME, { [`GET ${SERVERS}`]: () => failure(500, 'INTERNAL') });
    await openTab('Servers');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

describe('Settings tab', () => {
  it('saves the chosen policy and shows the new value', async () => {
    let policy = 'everyone';
    const api = open(ADMIN_ME, {
      [`GET ${SETTINGS}`]: () => json(200, { serverCreation: policy }),
      [`PATCH ${SETTINGS}`]: () => {
        policy = 'app_admins';
        return json(200, { serverCreation: 'app_admins' });
      },
    });
    await openTab('Settings');
    const everyone = await screen.findByRole('radio', { name: 'Everyone' });
    expect((everyone as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'App admins only' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(api.calls.find((call) => call.key === `PATCH ${SETTINGS}`)?.body).toEqual({
      serverCreation: 'app_admins',
    });
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'App admins only' }).checked).toBe(
      true,
    );
  });

  it('shows a save failure in plain words', async () => {
    open(ADMIN_ME, { [`PATCH ${SETTINGS}`]: () => failure(403, 'FORBIDDEN') });
    await openTab('Settings');
    await screen.findByRole('radio', { name: 'Everyone' });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('shows loading then an error with Retry', async () => {
    const held = defer<Response>();
    let calls = 0;
    open(ADMIN_ME, {
      [`GET ${SETTINGS}`]: () => {
        calls += 1;
        return calls === 1 ? held.promise : json(200, { serverCreation: 'everyone' });
      },
    });
    await openTab('Settings');
    expect(await screen.findByLabelText('Loading settings')).toBeTruthy();
    held.resolve(failure(500, 'INTERNAL'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('radio', { name: 'Everyone' })).toBeTruthy();
  });
});

describe('Activity tab', () => {
  it('renders entries with ids only', async () => {
    open(ADMIN_ME);
    await openTab('Activity');
    const row = await rowOf(/app.user.disable/);
    expect(within(row).getByText('You')).toBeTruthy();
    expect(within(row).getByText('target-1')).toBeTruthy();
  });

  it('shows loading, empty and error states', async () => {
    const held = defer<Response>();
    let calls = 0;
    open(ADMIN_ME, {
      [`GET ${AUDIT}`]: () => {
        calls += 1;
        if (calls === 1) return held.promise;
        return calls === 2 ? page([]) : failure(500, 'INTERNAL');
      },
    });
    await openTab('Activity');
    expect(await screen.findByLabelText('Loading activity')).toBeTruthy();
    held.resolve(failure(500, 'INTERNAL'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/No activity/)).toBeTruthy();
  });
});
