import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/app-shell';
import {
  SA,
  SB,
  SERVER_A,
  SERVER_B,
  ME,
  channel,
  cid,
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

const base = {
  'GET /api/me': () => json(200, ME),
  'GET /api/servers': () => page([SERVER_A, SERVER_B]),
};
const accepted = () =>
  json(200, { server: SERVER_B, member: { userId: ME.id, displayName: 'A', role: 'member' } });

describe('invite page', () => {
  it('removes the code from the address, joins on "Join server" and goes to the server', async () => {
    const { calls } = installApi({
      ...base,
      'POST /api/invites/accept': accepted,
      [`GET /api/servers/${SB}/channels`]: () => json(200, { items: [channel(cid(1), 'general')] }),
    });
    openAt('/invite#code=abc-123');
    render(<AppShell />);
    await screen.findByRole('heading', { name: 'Join this server?' });
    await waitFor(() => {
      expect(window.location.hash).toBe('');
    });
    expect(window.location.pathname).toBe('/invite');
    fireEvent.click(screen.getByRole('button', { name: 'Join server' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe(`/s/${SB}/c/${cid(1)}`);
    });
    expect(calls.find((call) => call.key === 'POST /api/invites/accept')?.body).toEqual({
      code: 'abc-123',
    });
    await screen.findByRole('link', { name: /general/ });
  });

  it('shows the INVITE_INVALID text and no retry', async () => {
    installApi({ ...base, 'POST /api/invites/accept': () => failure(400, 'INVITE_INVALID') });
    openAt('/invite#code=old');
    render(<AppShell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Join server' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This invite has expired or was revoked. Ask for a new one',
    );
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('shows BANNED as "You cannot join this server"', async () => {
    installApi({ ...base, 'POST /api/invites/accept': () => failure(403, 'BANNED') });
    openAt('/invite#code=x');
    render(<AppShell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Join server' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You cannot join this server');
  });

  it('offers Retry for other errors and joins on the second try', async () => {
    let attempts = 0;
    installApi({
      ...base,
      'POST /api/invites/accept': () => (attempts++ === 0 ? failure(500, 'INTERNAL') : accepted()),
      [`GET /api/servers/${SB}/channels`]: () => json(200, { items: [] }),
    });
    openAt('/invite#code=x');
    render(<AppShell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Join server' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe(`/s/${SB}`);
    });
  });

  it('says the link is incomplete when the address has no code', async () => {
    installApi(base);
    openAt('/invite');
    render(<AppShell />);
    expect(await screen.findByText('This link is incomplete. Ask for a new invite.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join server' })).toBeNull();
  });

  it('"Not now" goes to the start', async () => {
    installApi(base);
    openAt('/invite#code=x');
    render(<AppShell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(window.location.pathname).toBe('/');
    expect(await screen.findByText('Alice Example')).toBeTruthy();
  });

  it('signed out: asks to sign in and keeps the fragment in the login return path', async () => {
    installApi({ 'GET /api/me': () => failure(401, 'UNAUTHENTICATED') });
    openAt('/invite#code=abc');
    render(<AppShell />);
    expect(await screen.findByText('Sign in to join this server')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe('/api/auth/login?returnTo=%2Finvite%23code%3Dabc');
  });
});

describe('server settings', () => {
  const open = (role: string, extra: Record<string, () => Response> = {}) => {
    const server = { ...SERVER_A, myRole: role };
    const { calls } = installApi({
      ...base,
      'GET /api/servers': () => page([server, SERVER_B]),
      [`GET /api/servers/${SA}/channels`]: () => json(200, { items: [] }),
      ...extra,
    });
    openAt(`/s/${SA}/settings`);
    render(<AppShell />);
    return calls;
  };

  it('renders NoPermission for a member', async () => {
    open('member');
    expect(await screen.findByRole('heading', { name: 'No permission' })).toBeTruthy();
    expect(screen.getByText('Only owners and admins can change server settings')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('gives a moderator the Invites tab and no settings form', async () => {
    open('moderator');
    expect(await screen.findByRole('tab', { name: 'Invites' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('admin renames, changes visibility, sees Saved and has no delete', async () => {
    const calls = open('admin', {
      [`PATCH /api/servers/${SA}`]: () =>
        json(200, { id: SA, name: 'Renamed', visibility: 'public' }),
    });
    const name = await screen.findByRole('textbox', { name: 'Server name' });
    expect((name as HTMLInputElement).value).toBe('Design Team');
    fireEvent.change(name, { target: { value: ' Renamed ' } });
    fireEvent.click(screen.getByRole('radio', { name: /Public/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(calls.find((call) => call.key === `PATCH /api/servers/${SA}`)?.body).toEqual({
      name: 'Renamed',
      visibility: 'public',
    });
    expect(screen.queryByRole('button', { name: 'Delete server' })).toBeNull();
  });

  it('shows a save error in plain words and disables Save for an empty name', async () => {
    open('owner', { [`PATCH /api/servers/${SA}`]: () => failure(409, 'CONFLICT') });
    const name = await screen.findByRole('textbox', { name: 'Server name' });
    fireEvent.change(name, { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That name is taken.');
    fireEvent.change(name, { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('owner delete needs the typed name, then removes the server and goes to the start', async () => {
    let listed = [{ ...SERVER_A, myRole: 'owner' }, SERVER_B];
    const calls = open('owner', {
      'GET /api/servers': () => page(listed),
      [`DELETE /api/servers/${SA}`]: () => {
        listed = [SERVER_B];
        return new Response(null, { status: 204 });
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete server' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete Design Team?' });
    const confirm = within(dialog).getByRole('button', { name: 'Delete server' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Type the server name' }), {
      target: { value: 'Design Team' },
    });
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Design Team' })).toBeNull();
    });
    expect(calls.some((call) => call.key === `DELETE /api/servers/${SA}`)).toBe(true);
  });

  it('can cancel the delete dialog', async () => {
    open('owner');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete server' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
