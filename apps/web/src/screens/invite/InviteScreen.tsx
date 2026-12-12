import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { acceptInvite } from '../../api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { navigate } from '../../router';
import { useSubmit } from '../../use-submit';
import type { ErrorCode } from '@chatlab/contracts';
import { inviteStrings } from './strings';

const FRAGMENT_KEY = 'code';
const INVITE_PATH = '/invite';

const FINAL_FAILURES: readonly ErrorCode[] = ['INVITE_INVALID', 'BANNED', 'USER_DISABLED'];

function readCodeFromFragment(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get(FRAGMENT_KEY) ?? '';
}

type FailureProps = Readonly<{ code: ErrorCode | null; text: string; onRetry: () => void }>;

/** Invalid, banned and disabled are final answers; anything else may work on a retry. */
function Failure({ code, text, onRetry }: FailureProps): ReactElement {
  if (code !== null && FINAL_FAILURES.includes(code)) return <p role="alert">{text}</p>;
  return <ErrorState message={text} onRetry={onRetry} />;
}

function JoinPrompt({ code }: Readonly<{ code: string }>): ReactElement {
  const { isBusy, errorText, errorCode, run } = useSubmit();
  const join = (): void => {
    run(
      () => acceptInvite(code),
      (accepted) => {
        navigate(`/s/${encodeURIComponent(accepted.server.id)}`);
      },
    );
  };
  return (
    <main className="centred">
      <h1>{inviteStrings.title}</h1>
      {errorText === null ? null : <Failure code={errorCode} text={errorText} onRetry={join} />}
      <div className="form-actions">
        <Button
          onClick={() => {
            navigate('/');
          }}
        >
          {inviteStrings.notNow}
        </Button>
        <Button variant="primary" disabled={isBusy} aria-busy={isBusy} onClick={join}>
          {inviteStrings.join}
        </Button>
      </div>
    </main>
  );
}

/** Page for `/invite#code=...`: takes the code out of the address, then asks to join. */
export function InviteScreen(): ReactElement {
  const [code] = useState(readCodeFromFragment);
  useEffect(() => {
    window.history.replaceState(null, '', INVITE_PATH);
  }, []);
  if (code !== '') return <JoinPrompt code={code} />;
  return (
    <main className="centred">
      <p>{inviteStrings.incomplete}</p>
    </main>
  );
}
