import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';

const TOAST_MILLISECONDS = 6000;

type ToastProps = Readonly<{ message: string; onDismiss: () => void }>;

/** A short polite notice that removes itself; never the only report of an error. */
function Toast({ message, onDismiss }: ToastProps): ReactElement {
  useEffect(() => {
    const timer = setTimeout(onDismiss, TOAST_MILLISECONDS);
    return () => {
      clearTimeout(timer);
    };
  }, [onDismiss]);
  return (
    <div role="status" className="toast">
      {message}
    </div>
  );
}

type ToastState = Readonly<{ id: number; message: string }>;

/** Holds one toast: render `toast` somewhere on the screen and call `showToast` to raise it. */
export function useToast(): { toast: ReactElement | null; showToast: (message: string) => void } {
  const [current, setCurrent] = useState<ToastState | null>(null);
  const dismiss = useCallback(() => {
    setCurrent(null);
  }, []);
  const showToast = useCallback((message: string) => {
    setCurrent((previous) => ({ id: (previous?.id ?? 0) + 1, message }));
  }, []);
  const toast =
    current === null ? null : (
      <Toast key={current.id} message={current.message} onDismiss={dismiss} />
    );
  return { toast, showToast };
}
