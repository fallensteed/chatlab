import type { ReactElement } from 'react';
import { Button } from './components/Button';
import { Skeleton } from './components/Skeleton';
import { returnPath, screenForPath } from './router';
import { SignInScreen } from './screens/signin/SignInScreen';
import type { SignInNotice } from './screens/signin/SignInScreen';
import { useSession } from './session';
import type { Session } from './session';
import { strings } from './strings';

function noticeFor(session: Session): SignInNotice {
  if (session.status === 'disabled') return 'disabled';
  if (session.status === 'unavailable') return 'unavailable';
  if (session.status === 'signedOut' && session.hasEnded) return 'ended';
  return screenForPath(window.location.pathname) === 'signin-failed' ? 'failed' : 'none';
}

type SignedInShellProps = Readonly<{
  displayName: string;
  signOutFailed: boolean;
  onSignOut: () => void;
}>;

function SignedInShell({
  displayName,
  signOutFailed,
  onSignOut,
}: SignedInShellProps): ReactElement {
  return (
    <div className="shell">
      <header className="shell-header">
        <h1>{strings.productName}</h1>
        <span>{displayName}</span>
        <Button variant="quiet" onClick={onSignOut}>
          {strings.signOut}
        </Button>
        {signOutFailed ? <p role="alert">{strings.signOutFailed}</p> : null}
      </header>
      <nav aria-label={strings.serversNav} className="shell-rail" />
      <nav aria-label={strings.channelsNav} className="shell-channels" />
      <main className="shell-main">
        <p>{strings.noChannelSelected}</p>
      </main>
    </div>
  );
}

/** Top-level frame: skeleton while loading, sign-in when nobody is signed in, else the shell grid. */
export function AppShell(): ReactElement {
  const { session, hasSignOutFailed, reload, endSession } = useSession();

  if (session.status === 'loading') {
    return (
      <main className="centred">
        <Skeleton />
      </main>
    );
  }
  if (session.status === 'signedIn') {
    return (
      <SignedInShell
        displayName={session.me.displayName}
        signOutFailed={hasSignOutFailed}
        onSignOut={() => void endSession()}
      />
    );
  }
  const requestId = session.status === 'unavailable' ? session.requestId : undefined;
  const { pathname, search } = window.location;
  return (
    <SignInScreen
      notice={noticeFor(session)}
      returnTo={returnPath(pathname, search)}
      requestId={requestId}
      onRetry={reload}
    />
  );
}
