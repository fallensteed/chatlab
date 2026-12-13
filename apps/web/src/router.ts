import { useEffect, useState } from 'react';

export type Screen = 'signin-failed' | 'app';

export type Route =
  | { kind: 'home' }
  | { kind: 'invite' }
  | { kind: 'admin' }
  | { kind: 'server'; serverId: string; channelId?: string }
  | { kind: 'settings'; serverId: string };

const SERVER_PATH = /^\/s\/([^/]+)(?:\/(settings)|\/c\/([^/]+))?\/?$/;
const INVITE_PATH = '/invite';
const ADMIN_PATH = '/admin';
const NAVIGATE_EVENT = 'chatlab:navigate';

const SIGNIN_PATHS = ['/signin', '/signin-failed'];
const SIGNIN_FAILED_PATH = '/signin-failed';
const LOGIN_ROUTE = '/api/auth/login';

/** Chooses the screen for a path; the sign-in screens only show when nobody is signed in. */
export function screenForPath(pathname: string): Screen {
  return pathname === SIGNIN_FAILED_PATH ? 'signin-failed' : 'app';
}

/** The place to return to after sign-in; the sign-in pages themselves return to the root. */
export function returnPath(pathname: string, search: string, hash = ''): string {
  return SIGNIN_PATHS.includes(pathname) ? '/' : `${pathname}${search}${hash}`;
}

/** Reads the app route from a path; anything unknown is the home route. */
export function routeForPath(pathname: string): Route {
  if (pathname === INVITE_PATH) return { kind: 'invite' };
  if (pathname === ADMIN_PATH) return { kind: 'admin' };
  const match = SERVER_PATH.exec(pathname);
  if (match?.[1] === undefined) return { kind: 'home' };
  const serverId = decodeURIComponent(match[1]);
  if (match[2] !== undefined) return { kind: 'settings', serverId };
  if (match[3] !== undefined)
    return { kind: 'server', serverId, channelId: decodeURIComponent(match[3]) };
  return { kind: 'server', serverId };
}

/** Moves to a path without reloading. */
export function navigate(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/** Like `navigate` but swaps the current history entry, so Back skips the redirect. */
export function redirect(path: string): void {
  window.history.replaceState(null, '', path);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/** The current route, updated by `navigate` and the browser's back and forward buttons. */
export function useRoute(): Route {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const update = (): void => {
      setPath(window.location.pathname);
    };
    window.addEventListener(NAVIGATE_EVENT, update);
    window.addEventListener('popstate', update);
    return () => {
      window.removeEventListener(NAVIGATE_EVENT, update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return routeForPath(path);
}

/** The login route that starts the OIDC flow and comes back to `returnTo`. */
export function loginUrl(returnTo: string): string {
  return `${LOGIN_ROUTE}?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Shows the sign-in page address without reloading. */
export function showSignInPath(): void {
  window.history.replaceState(null, '', '/signin');
}
