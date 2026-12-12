import { useEffect, useRef, useState } from 'react';
import { updateReadState } from '../../api';

/** How long the newest message must stay visible before it counts as read. */
export const READ_DELAY_MS = 1000;

const isTabActive = (): boolean => document.hasFocus() && document.visibilityState === 'visible';

function useTabActive(): boolean {
  const [isActive, setIsActive] = useState(isTabActive);
  useEffect(() => {
    const update = (): void => {
      setIsActive(isTabActive());
    };
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return isActive;
}

/** Sends read state once the newest message was visible for 1 s in a focused tab. */
export function useReadState(channelId: string, newestSeq: number | null, isReady: boolean): void {
  const isActive = useTabActive();
  const sent = useRef<{ channelId: string; seq: number } | null>(null);
  useEffect(() => {
    if (!isReady || !isActive || newestSeq === null) return;
    const previous = sent.current;
    if (previous?.channelId === channelId && previous.seq >= newestSeq) return;
    const timer = setTimeout(() => {
      sent.current = { channelId, seq: newestSeq };
      void updateReadState(channelId, newestSeq);
    }, READ_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [channelId, newestSeq, isReady, isActive]);
}
