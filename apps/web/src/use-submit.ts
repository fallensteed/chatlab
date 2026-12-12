import { useCallback, useState } from 'react';
import type { ErrorCode } from '@chatlab/contracts';
import type { ApiResult } from './api';
import { messageFor } from './strings';

type Overrides = Partial<Record<ErrorCode, string>>;

type Submission = Readonly<{
  isBusy: boolean;
  errorText: string | null;
  errorCode: ErrorCode | null;
  run: <Data>(call: () => Promise<ApiResult<Data>>, onSuccess: (data: Data) => void) => void;
}>;

/** Runs one write at a time and keeps its busy flag and plain-words error for the form. */
export function useSubmit(overrides: Overrides = {}): Submission {
  const [isBusy, setIsBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<ErrorCode | null>(null);

  const run = useCallback(
    <Data>(call: () => Promise<ApiResult<Data>>, onSuccess: (data: Data) => void): void => {
      setIsBusy(true);
      setErrorCode(null);
      void call().then((answer) => {
        setIsBusy(false);
        if (answer.ok) onSuccess(answer.data);
        else setErrorCode(answer.code);
      });
    },
    [],
  );

  const errorText = errorCode === null ? null : (overrides[errorCode] ?? messageFor(errorCode));
  return { isBusy, errorText, errorCode, run };
}
