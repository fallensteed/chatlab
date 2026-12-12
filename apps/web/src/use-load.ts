import { useCallback, useEffect, useRef, useState } from 'react';
import type { ErrorCode } from '@chatlab/contracts';
import type { ApiResult } from './api';

export type Loaded<Data> =
  | { status: 'loading' }
  | { status: 'error'; code: ErrorCode; requestId?: string | undefined }
  | { status: 'ready'; data: Data };

type Keyed<Data> = { key: string; value: Loaded<Data> };

const LOADING = { status: 'loading' } as const;

/**
 * Loads data when `key` changes and again on `reload`. Ready data stays on screen while a
 * reload runs (no flash after the user's own write); an error is cleared so Retry shows work.
 */
export function useLoad<Data>(
  load: () => Promise<ApiResult<Data>>,
  key: string,
): { state: Loaded<Data>; reload: () => void } {
  const [result, setResult] = useState<Keyed<Data> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  useEffect(() => {
    let isCurrent = true;
    void latestLoad.current().then((answer) => {
      if (!isCurrent) return;
      const value: Loaded<Data> = answer.ok
        ? { status: 'ready', data: answer.data }
        : { status: 'error', code: answer.code, requestId: answer.requestId };
      setResult({ key, value });
    });
    return () => {
      isCurrent = false;
    };
  }, [key, attempt]);

  const reload = useCallback(() => {
    setResult((previous) => (previous?.value.status === 'ready' ? previous : null));
    setAttempt((count) => count + 1);
  }, []);

  const state = result?.key === key ? result.value : LOADING;
  return { state, reload };
}
