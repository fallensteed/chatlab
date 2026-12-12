export type Screen = 'signin-failed' | 'app';

const SIGNIN_PATHS = ['/signin', '/signin-failed'];
const SIGNIN_FAILED_PATH = '/signin-failed';
const LOGIN_ROUTE = '/api/auth/login';

/** Chooses the screen for a path; the sign-in screens only show when nobody is signed in. */
export function screenForPath(pathname: string): Screen {
  return pathname === SIGNIN_FAILED_PATH ? 'signin-failed' : 'app';
}

/** The place to return to after sign-in; the sign-in pages themselves return to the root. */
export function returnPath(pathname: string, search: string): string {
  return SIGNIN_PATHS.includes(pathname) ? '/' : `${pathname}${search}`;
}

/** The login route that starts the OIDC flow and comes back to `returnTo`. */
export function loginUrl(returnTo: string): string {
  return `${LOGIN_ROUTE}?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Shows the sign-in page address without reloading. */
export function showSignInPath(): void {
  window.history.replaceState(null, '', '/signin');
}
