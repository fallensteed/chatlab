import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/app-shell';

const ME = {
  id: '0192f0f0-0000-7000-8000-000000000001',
  displayName: 'Alice Example',
  isAppAdmin: false,
};
const NO_SERVERS = { items: [], nextCursor: null };
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const errorBody = (code: string) => ({ error: { code, message: 'x', requestId: 'req-1' } });

let fetchMock: ReturnType<typeof vi.fn>;
const answer = (...responses: (Response | Error)[]): void => {
  for (const response of responses) {
    if (response instanceof Error) fetchMock.mockRejectedValueOnce(response);
    else fetchMock.mockResolvedValueOnce(response);
  }
};
const openAt = (path: string): void => {
  window.history.replaceState(null, '', path);
};

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  openAt('/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AppShell loading', () => {
  it('shows a busy skeleton region until /api/me answers', async () => {
    answer(json(200, ME));
    render(<AppShell />);
    expect(screen.getByRole('status', { name: 'Loading' }).getAttribute('aria-busy')).toBe('true');
    await screen.findByText('Alice Example');
    expect(fetchMock).toHaveBeenCalledWith('/api/me');
  });
});

describe('AppShell signed in', () => {
  it('shows the display name and the three landmarks', async () => {
    answer(json(200, ME));
    render(<AppShell />);
    await screen.findByText('Alice Example');
    expect(screen.getByRole('navigation', { name: 'Servers' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Channels' })).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
  });

  it('signs out through the logout route and shows the sign-in screen with the reason', async () => {
    answer(json(200, ME), json(200, NO_SERVERS), new Response(null, { status: 204 }));
    render(<AppShell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByText('Your session ended');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/logout', { method: 'POST' });
    expect(window.location.pathname).toBe('/signin');
    expect(screen.queryByText('Alice Example')).toBeNull();
  });

  it.each([
    ['a failed answer', json(500, errorBody('INTERNAL'))],
    ['a network failure', new Error('offline')],
  ])('stays signed in and says so after %s on sign out', async (_name, failure) => {
    answer(json(200, ME), json(200, NO_SERVERS), failure);
    render(<AppShell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByText('Sign-out did not complete. Try again.');
    expect(screen.getByText('Alice Example')).toBeTruthy();
  });
});

describe('AppShell signed out', () => {
  it('renders the sign-in screen on 401 with a login link carrying the current path', async () => {
    openAt('/s/1/c/2?x=1');
    answer(json(401, errorBody('UNAUTHENTICATED')));
    render(<AppShell />);
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe(
      `/api/auth/login?returnTo=${encodeURIComponent('/s/1/c/2?x=1')}`,
    );
  });

  it('returns to the root from the sign-in pages', async () => {
    openAt('/signin');
    answer(json(401, errorBody('UNAUTHENTICATED')));
    render(<AppShell />);
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe('/api/auth/login?returnTo=%2F');
  });

  it('shows the failure line on /signin-failed', async () => {
    openAt('/signin-failed');
    answer(json(401, errorBody('UNAUTHENTICATED')));
    render(<AppShell />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sign-in did not complete. Try again.',
    );
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy();
  });

  it('shows the disabled message without a sign-in link on USER_DISABLED', async () => {
    answer(json(403, errorBody('USER_DISABLED')));
    render(<AppShell />);
    await screen.findByText('Your account is disabled. Ask an app admin');
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });
});

describe('AppShell unavailable', () => {
  it.each([
    ['an error body', json(503, errorBody('UNAVAILABLE')), 'req-1'],
    ['an unreadable body', new Response('nope', { status: 502 }), undefined],
    ['a network failure', new Error('offline'), undefined],
  ])('shows ErrorState for %s and retries', async (_name, failure, requestId) => {
    answer(failure, json(200, ME));
    render(<AppShell />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Sign-in is unavailable right now',
    );
    expect(screen.queryByText('Request id: req-1') !== null).toBe(requestId !== undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Alice Example');
  });
});
