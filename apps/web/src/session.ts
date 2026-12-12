import type { MeReadResponse } from '@chatlab/contracts';
import { useCallback, useEffect, useState } from 'react';
import { fetchMe, signOut } from './api';
import type { MeResult } from './api';
import { showSignInPath } from './router';

export type Session =
  | { status: 'loading' }
  | { status: 'signedIn'; me: MeReadResponse }
  | { status: 'signedOut'; hasEnded: boolean }
  | { status: 'disabled' }
  | { status: 'unavailable'; requestId?: string | undefined };

type SessionControls = {
  session: Session;
  hasSignOutFailed: boolean;
  reload: () => void;
  endSession: () => Promise<void>;
};

function sessionFrom(result: MeResult): Session {
  switch (result.kind) {
    case 'signedIn':
      return { status: 'signedIn', me: result.me };
    case 'signedOut':
      return { status: 'signedOut', hasEnded: false };
    case 'disabled':
      return { status: 'disabled' };
    case 'unavailable':
      return { status: 'unavailable', requestId: result.requestId };
  }
}

/** Holds who is signed in, in memory only; loads on mount and again on `reload`. */
export function useSession(): SessionControls {
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [hasSignOutFailed, setHasSignOutFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    void fetchMe().then((result) => {
      if (isCurrent) setSession(sessionFrom(result));
    });
    return () => {
      isCurrent = false;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setSession({ status: 'loading' });
    setAttempt((count) => count + 1);
  }, []);

  const endSession = useCallback(async () => {
    if (await signOut()) {
      showSignInPath();
      setSession({ status: 'signedOut', hasEnded: true });
      return;
    }
    setHasSignOutFailed(true);
  }, []);

  return { session, hasSignOutFailed, reload, endSession };
}
