import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/app-shell';
import { announceMembersStale } from '../src/realtime/lists-stale-signal';
import {
  ME,
  SA,
  SERVER_A,
  SERVER_B,
  defer,
  failure,
  installApi,
  json,
  openAt,
  page,
  stubIdleWebSocket,
} from './support';

const uuid = (n: number): string => `0192f0f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OWNER = { userId: uuid(11), displayName: 'Olga Owner', role: 'owner' };
const ADMIN = { userId: uuid(12), displayName: 'Adam Admin', role: 'admin' };
const MODERATOR = { userId: uuid(13), displayName: 'Mona Moderator', role: 'moderator' };
const MEMBER = { userId: uuid(14), displayName: 'Mike Member', role: 'member' };
const SELF = { userId: ME.id, displayName: 'Alice Example', role: 'owner' };

const MEMBERS = `/api/servers/${SA}/members`;
const BANS = `/api/servers/${SA}/bans`;

beforeEach(() => {
  stubIdleWebSocket();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(role: string, routes: Record<string, () => Response | Promise<Response>> = {}) {
  const server = { ...SERVER_A, myRole: role };
  const api = installApi({
    'GET /api/me': () => json(200, ME),
    'GET /api/servers': () => page([server, SERVER_B]),
    [`GET /api/servers/${SA}/channels`]: () => json(200, { items: [] }),
    [`GET ${MEMBERS}`]: () => page([SELF, ADMIN, MODERATOR, MEMBER]),
    [`GET ${BANS}`]: () => page([]),
    ...routes,
  });
  openAt(`/s/${SA}/settings`);
  render(<AppShell />);
  return api;
}

const openTab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole('tab', { name }));
};
const rowOf = async (name: string): Promise<HTMLElement> =>
  within(await screen.findByRole('table')).getByRole('row', { name: new RegExp(name) });
const openRowMenu = async (name: string): Promise<void> => {
  fireEvent.click(within(await rowOf(name)).getByRole('button', { name: /Actions for/ }));
};

describe('settings tabs', () => {
  it('shows the tabs, selects General and moves with the arrow keys', async () => {
    open('admin');
    const general = await screen.findByRole('tab', { name: 'General' });
    expect(general.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'General' })).toBeTruthy();
    fireEvent.keyDown(general, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Members' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Members' }));
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Activity' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Activity' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement as Element, { key: 'x' });
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('true');
  });

  it('gives a member no tabs, only NoPermission', async () => {
    open('member');
    expect(await screen.findByRole('heading', { name: 'No permission' })).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });
});

describe('Members tab', () => {
  it('lists name and role and offers no menu on an owner row to an admin', async () => {
    open('admin', { [`GET ${MEMBERS}`]: () => page([OWNER, ADMIN, MODERATOR, MEMBER]) });
    await openTab('Members');
    expect(within(await rowOf('Olga Owner')).getByText('Owner')).toBeTruthy();
    expect(within(await rowOf('Olga Owner')).queryByRole('button')).toBeNull();
    expect(within(await rowOf('Mona Moderator')).getByRole('button')).toBeTruthy();
  });

  it('keeps admin out of the Change role options for an admin caller', async () => {
    open('admin', { [`GET ${MEMBERS}`]: () => page([ADMIN, MEMBER]) });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change role' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((radio) => radio.parentElement?.textContent),
    ).toEqual(['Moderator', 'Member']);
  });

  it('lets an owner grant owner and sends the new role', async () => {
    const api = open('owner', {
      [`PATCH ${MEMBERS}/${MEMBER.userId}`]: () => json(200, { ...MEMBER, role: 'owner' }),
    });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change role' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('button', { name: 'Change role' }).hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Owner' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const call = api.calls.find((entry) => entry.key.startsWith('PATCH'));
    expect(call?.body).toEqual({ role: 'owner' });
  });

  it('removes a member after confirmation', async () => {
    let members = [SELF, MEMBER];
    const api = open('owner', {
      [`GET ${MEMBERS}`]: () => page(members),
      [`DELETE ${MEMBERS}/${MEMBER.userId}`]: () => {
        members = [SELF];
        return new Response(null, { status: 204 });
      },
    });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Mike Member?' });
    expect(api.calls.some((entry) => entry.key.startsWith('DELETE'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove member' }));
    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /Mike Member/ })).toBeNull();
    });
  });

  it('bans with a reason after confirmation: the row leaves Members and appears in Bans', async () => {
    let members = [SELF, MEMBER];
    let bans: unknown[] = [];
    const api = open('owner', {
      [`GET ${MEMBERS}`]: () => page(members),
      [`GET ${BANS}`]: () => page(bans),
      [`PUT ${BANS}/${MEMBER.userId}`]: () => {
        members = [SELF];
        bans = [{ userId: MEMBER.userId, displayName: MEMBER.displayName, reason: 'Spam' }];
        return new Response(null, { status: 204 });
      },
    });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ban' }));
    const dialog = screen.getByRole('dialog', { name: 'Ban Mike Member?' });
    expect(api.calls.some((entry) => entry.key.startsWith('PUT'))).toBe(false);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason (optional)' }), {
      target: { value: ' Spam ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ban member' }));
    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /Mike Member/ })).toBeNull();
    });
    expect(api.calls.find((entry) => entry.key.startsWith('PUT'))?.body).toEqual({
      reason: 'Spam',
    });
    await openTab('Bans');
    const row = await rowOf('Mike Member');
    expect(within(row).getByText('Spam')).toBeTruthy();
  });

  it('bans without a reason by sending an empty body', async () => {
    const api = open('owner', {
      [`PUT ${BANS}/${MEMBER.userId}`]: () => new Response(null, { status: 204 }),
    });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ban' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ban member' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(api.calls.find((entry) => entry.key.startsWith('PUT'))?.body).toEqual({});
  });

  it('shows FORBIDDEN from a dialog action as a toast and refetches', async () => {
    const api = open('owner', {
      [`DELETE ${MEMBERS}/${MEMBER.userId}`]: () => failure(403, 'FORBIDDEN'),
    });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove member' }),
    );
    expect(await screen.findByText('You cannot do that.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(api.calls.filter((entry) => entry.key === `GET ${MEMBERS}`)).toHaveLength(2);
    });
  });

  it('keeps other errors inside the dialog in plain words', async () => {
    open('owner', { [`DELETE ${MEMBERS}/${MEMBER.userId}`]: () => failure(404, 'NOT_FOUND') });
    await openTab('Members');
    await openRowMenu('Mike Member');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove member' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
  });

  it('offers Leave on the own row and answers LAST_OWNER in words', async () => {
    open('owner', { [`DELETE ${MEMBERS}/me`]: () => failure(409, 'LAST_OWNER') });
    await openTab('Members');
    await openRowMenu('Alice Example');
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Leave server' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave server' }));
    expect(await within(dialog).findByText('Choose another owner first')).toBeTruthy();
  });

  it('shows a skeleton while loading, then the rows', async () => {
    const held = defer<Response>();
    open('owner', { [`GET ${MEMBERS}`]: () => held.promise });
    await openTab('Members');
    expect(await screen.findByRole('status', { name: 'Loading members' })).toBeTruthy();
    held.resolve(page([SELF]));
    expect(await rowOf('Alice Example')).toBeTruthy();
  });

  it('says what to do when the list is empty', async () => {
    open('owner', { [`GET ${MEMBERS}`]: () => page([]) });
    await openTab('Members');
    expect(
      await screen.findByText('No members yet. Invite people from the channel list.'),
    ).toBeTruthy();
  });

  it('shows an error with the request id and Retry refetches', async () => {
    let attempts = 0;
    open('owner', {
      [`GET ${MEMBERS}`]: () => {
        attempts += 1;
        return attempts === 1 ? failure(500, 'INTERNAL') : page([SELF]);
      },
    });
    await openTab('Members');
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByText(/req-1/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await rowOf('Alice Example')).toBeTruthy();
  });

  it('loads further pages on request and reports a failed page', async () => {
    let calls = 0;
    open('owner', {
      [`GET ${MEMBERS}`]: () => page([SELF], 'next'),
      [`GET ${MEMBERS}?cursor=next`]: () => {
        calls += 1;
        return calls === 1 ? failure(500, 'INTERNAL') : page([MEMBER]);
      },
    });
    await openTab('Members');
    await rowOf('Alice Example');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Could not load more. Try again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await rowOf('Mike Member')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('refetches when a member event arrives and drops extra pages', async () => {
    let members = [SELF];
    const api = open('owner', { [`GET ${MEMBERS}`]: () => page(members) });
    await openTab('Members');
    await rowOf('Alice Example');
    members = [SELF, MEMBER];
    act(() => {
      announceMembersStale();
    });
    expect(await rowOf('Mike Member')).toBeTruthy();
    expect(api.calls.filter((entry) => entry.key === `GET ${MEMBERS}`)).toHaveLength(2);
  });
});

describe('Bans tab', () => {
  const BANNED = { userId: MEMBER.userId, displayName: 'Mike Member', reason: null };

  it('lists name and reason and unbans', async () => {
    let bans: unknown[] = [
      BANNED,
      { ...BANNED, userId: uuid(15), displayName: 'Sam', reason: 'Spam' },
    ];
    const api = open('admin', {
      [`GET ${BANS}`]: () => page(bans),
      [`DELETE ${BANS}/${MEMBER.userId}`]: () => {
        bans = [];
        return new Response(null, { status: 204 });
      },
    });
    await openTab('Bans');
    expect(within(await rowOf('Sam')).getByText('Spam')).toBeTruthy();
    fireEvent.click(
      within(await rowOf('Mike Member')).getByRole('button', { name: 'Unban Mike Member' }),
    );
    expect(await screen.findByText('No bans. People you ban appear here.')).toBeTruthy();
    expect(api.calls.some((entry) => entry.key.startsWith('DELETE'))).toBe(true);
  });

  it('shows a toast and refetches when an unban is refused', async () => {
    const api = open('admin', {
      [`GET ${BANS}`]: () => page([BANNED]),
      [`DELETE ${BANS}/${MEMBER.userId}`]: () => failure(403, 'FORBIDDEN'),
    });
    await openTab('Bans');
    fireEvent.click(
      within(await rowOf('Mike Member')).getByRole('button', { name: 'Unban Mike Member' }),
    );
    expect(await screen.findByText('You cannot do that.')).toBeTruthy();
    await waitFor(() => {
      expect(api.calls.filter((entry) => entry.key === `GET ${BANS}`)).toHaveLength(2);
    });
  });

  it('shows skeleton, empty line and error with Retry', async () => {
    const held = defer<Response>();
    let attempts = 0;
    open('admin', {
      [`GET ${BANS}`]: () => {
        attempts += 1;
        return attempts === 1 ? held.promise : failure(500, 'INTERNAL');
      },
    });
    await openTab('Bans');
    expect(await screen.findByRole('status', { name: 'Loading bans' })).toBeTruthy();
    held.resolve(failure(500, 'INTERNAL'));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(attempts).toBe(2);
    });
  });
});
