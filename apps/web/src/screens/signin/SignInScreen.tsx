import type { ReactElement } from 'react';
import { ErrorState } from '../../components/ErrorState';
import { loginUrl } from '../../router';
import { strings } from '../../strings';
import { signInStrings } from './strings';

export type SignInNotice = 'none' | 'ended' | 'failed' | 'disabled' | 'unavailable' | 'invite';

type SignInScreenProps = Readonly<{
  notice: SignInNotice;
  returnTo: string;
  requestId?: string | undefined;
  onRetry: () => void;
}>;

const NOTICE_LINES = {
  ended: signInStrings.ended,
  failed: signInStrings.failed,
  disabled: signInStrings.disabled,
  invite: signInStrings.invite,
} as const;

function Notice({ notice }: Readonly<{ notice: keyof typeof NOTICE_LINES }>): ReactElement {
  return (
    <p role={notice === 'ended' || notice === 'invite' ? 'status' : 'alert'}>
      {NOTICE_LINES[notice]}
    </p>
  );
}

/** Product name, a reason line when there is one, and the Sign in link (hidden when disabled). */
export function SignInScreen({
  notice,
  returnTo,
  requestId,
  onRetry,
}: SignInScreenProps): ReactElement {
  return (
    <main className="signin">
      <h1>{strings.productName}</h1>
      {notice === 'unavailable' ? (
        <ErrorState message={signInStrings.unavailable} requestId={requestId} onRetry={onRetry} />
      ) : (
        <>
          {notice === 'none' ? null : <Notice notice={notice} />}
          {notice === 'disabled' ? null : (
            <a className="button button-primary" href={loginUrl(returnTo)}>
              {signInStrings.signIn}
            </a>
          )}
        </>
      )}
    </main>
  );
}
