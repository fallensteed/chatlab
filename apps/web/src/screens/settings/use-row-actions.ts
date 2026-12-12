import { useCallback } from 'react';
import type { ReactElement } from 'react';
import type { ApiResult } from '../../api';
import { useToast } from '../../components/Toast';
import { messageFor } from '../../strings';

type RowActions = Readonly<{
  toast: ReactElement | null;
  /** Wraps a write: a FORBIDDEN answer closes the dialog, raises a toast and refetches. */
  guard: <Data>(
    call: () => Promise<ApiResult<Data>>,
    onForbidden: () => void,
  ) => () => Promise<ApiResult<Data>>;
  /** Runs a write that has no dialog; any failure raises a toast, and the table refetches. */
  runDirect: (call: () => Promise<ApiResult<unknown>>) => void;
}>;

/** What every table row action shares: the toast, the FORBIDDEN rule and the refetch. */
export function useRowActions(reload: () => void): RowActions {
  const { toast, showToast } = useToast();
  const guard: RowActions['guard'] = useCallback(
    (call, onForbidden) => async () => {
      const answer = await call();
      if (!answer.ok && answer.code === 'FORBIDDEN') {
        onForbidden();
        showToast(messageFor('FORBIDDEN'));
        reload();
      }
      return answer;
    },
    [reload, showToast],
  );
  const runDirect = useCallback(
    (call: () => Promise<ApiResult<unknown>>): void => {
      void call().then((answer) => {
        if (!answer.ok) showToast(messageFor(answer.code));
        reload();
      });
    },
    [reload, showToast],
  );
  return { toast, guard, runDirect };
}
