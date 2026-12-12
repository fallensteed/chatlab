import type { ReactElement } from 'react';
import { strings } from '../strings';
import { Button } from './Button';

type ErrorStateProps = Readonly<{
  message: string;
  requestId?: string | undefined;
  onRetry: () => void;
}>;

/** Plain-words error with a Retry button and the small request id for support. */
export function ErrorState({ message, requestId, onRetry }: ErrorStateProps): ReactElement {
  return (
    <div className="error-state" role="alert">
      <p>{message}</p>
      {requestId === undefined ? null : (
        <small>
          {strings.requestIdLabel}: {requestId}
        </small>
      )}
      <Button onClick={onRetry}>{strings.retry}</Button>
    </div>
  );
}
