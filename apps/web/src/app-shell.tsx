import type { ReactElement } from 'react';
import { Skeleton } from './components/Skeleton';
import { returnPath, routeForPath, screenForPath, useRoute } from './router';
import { InviteScreen } from './screens/invite/InviteScreen';
import { Shell } from './screens/shell/Shell';
import { SignInScreen } from './screens/signin/SignInScreen';
import type { SignInNotice } from './screens/signin/SignInScreen';
import { useSession } from './session';
import type { Session } from './session';

function noticeFor(session: Session): SignInNotice {
  if (session.status === 'disabled') return 'disabled';
  if (session.status === 'unavailable') return 'unavailable';
  if (session.status === 'signedOut' && session.hasEnded) return 'ended';
  if (routeForPath(window.location.pathname).kind === 'invite') return 'invite';
  return screenForPath(window.location.pathname) === 'signin-failed' ? 'failed' : 'none';
}

/** Top-level frame: skeleton while loading, sign-in when nobody is signed in, else the shell grid. */
export function AppShell(): ReactElement {
  const { session, hasSignOutFailed, reload, endSession } = useSession();
  const route = useRoute();

  if (session.status === 'loading') {
    return (
      <main className="centred">
        <Skeleton />
      </main>
    );
  }
  if (session.status === 'signedIn') {
    if (route.kind === 'invite') return <InviteScreen />;
    return (
      <Shell
        userId={session.me.id}
        isAppAdmin={session.me.isAppAdmin}
        displayName={session.me.displayName}
        signOutFailed={hasSignOutFailed}
        onSignOut={() => void endSession()}
      />
    );
  }
  const requestId = session.status === 'unavailable' ? session.requestId : undefined;
  const { pathname, search, hash } = window.location;
  return (
    <SignInScreen
      notice={noticeFor(session)}
      returnTo={returnPath(pathname, search, hash)}
      requestId={requestId}
      onRetry={reload}
    />
  );
}
