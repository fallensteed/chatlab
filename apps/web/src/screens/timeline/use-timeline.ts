import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { deleteMessage, editMessage, fetchMessages, sendMessage } from '../../api';
import { useReadState } from './use-read-state';
import { startRealtimeClient } from '../../realtime/socket';
import type { ConnectionStatus, RealtimeClient } from '../../realtime/socket';
import {
  addPending,
  applyChannelEvent,
  applyPage,
  discardPending,
  emptyTimeline,
  failPending,
  resetForResync,
} from '../../realtime/timeline-store';
import type { Timeline } from '../../realtime/timeline-store';

export type TimelineView = 'loading' | 'error' | 'ready' | 'cannotSee';

export type TimelineHandle = Readonly<{
  view: TimelineView;
  timeline: Timeline;
  connection: ConnectionStatus;
  send: (body: string, attachmentIds?: readonly string[], clientKey?: string) => void;
  discard: (clientKey: string) => void;
  edit: (messageId: string, body: string) => void;
  remove: (messageId: string) => void;
  loadOlder: () => void;
  reload: () => void;
}>;

const socketUrl = (): string =>
  `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/ws`;

type TimelineState = Readonly<{
  timeline: Timeline;
  setTimeline: Dispatch<SetStateAction<Timeline>>;
  latest: RefObject<Timeline>;
  setView: (view: TimelineView) => void;
}>;

/** Fetches page 1 of a channel into the timeline; resolves to false when it failed. */
async function loadFirstPage(channelId: string, state: TimelineState): Promise<void> {
  const answer = await fetchMessages(channelId, null);
  if (!answer.ok) {
    state.setView('error');
    return;
  }
  state.setTimeline((current) => applyPage(current, answer.data.items, answer.data.nextCursor));
  state.setView('ready');
}

/** Opens the socket for one channel and feeds its events into the timeline. */
function useLiveChannel(
  channelId: string,
  state: TimelineState,
  setConnection: (status: ConnectionStatus) => void,
  attempt: number,
): void {
  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    const current = stateRef.current;
    current.setTimeline(emptyTimeline);
    current.setView('loading');
    const holder: { client: RealtimeClient | null } = { client: null };
    const subscribe = (lastSeq: number | null): void => {
      holder.client?.send({ type: 'subscribe', channels: [{ channelId, lastSeq }] });
    };
    holder.client = startRealtimeClient({
      createSocket: () => new WebSocket(socketUrl()),
      onStatus: setConnection,
      onEvent: (event) => {
        const live = stateRef.current;
        if (event.type === 'ready') subscribe(live.latest.current.lastSeq);
        else if (event.type === 'subscribeDenied') live.setView('cannotSee');
        else if (event.type === 'resyncRequired') {
          live.setTimeline(resetForResync);
          void loadFirstPage(channelId, live).then(() => {
            subscribe(null);
          });
        } else if (event.scope === 'channel' && event.channelId === channelId) {
          live.setTimeline((timeline) => applyChannelEvent(timeline, event));
        }
      },
    });
    void loadFirstPage(channelId, current);
    return () => {
      holder.client?.stop();
    };
  }, [channelId, setConnection, attempt]);
}

/** Sends a message with a pending row at once; a failure leaves it marked for retry. */
function useSender(
  channelId: string,
  setTimeline: Dispatch<SetStateAction<Timeline>>,
): TimelineHandle['send'] {
  return useCallback(
    (body: string, attachmentIds: readonly string[] = [], clientKey = crypto.randomUUID()) => {
      setTimeline((current) => addPending(current, clientKey, body, attachmentIds));
      const request = {
        clientKey,
        ...(body === '' ? {} : { body }),
        ...(attachmentIds.length === 0 ? {} : { attachmentIds: [...attachmentIds] }),
      };
      void sendMessage(channelId, request).then((answer) => {
        if (!answer.ok) setTimeline((current) => failPending(current, clientKey));
      });
    },
    [channelId, setTimeline],
  );
}

/** Loads a channel, keeps it live over the socket and exposes the actions of the timeline. */
export function useTimeline(channelId: string): TimelineHandle {
  const [timeline, setTimeline] = useState<Timeline>(emptyTimeline);
  const [view, setView] = useState<TimelineView>('loading');
  const [connection, setConnection] = useState<ConnectionStatus>('connecting');
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(timeline);
  latest.current = timeline;
  useReadState(channelId, timeline.lastSeq, view === 'ready');
  useLiveChannel(channelId, { timeline, setTimeline, latest, setView }, setConnection, attempt);

  const send = useSender(channelId, setTimeline);
  const loadOlder = useCallback(() => {
    const cursor = latest.current.nextCursor;
    if (cursor === null) return;
    void fetchMessages(channelId, cursor).then((answer) => {
      if (answer.ok) {
        setTimeline((current) => applyPage(current, answer.data.items, answer.data.nextCursor));
      }
    });
  }, [channelId]);

  return {
    view,
    timeline,
    connection,
    send,
    loadOlder,
    discard: (clientKey) => {
      setTimeline((current) => discardPending(current, clientKey));
    },
    edit: (messageId, body) => void editMessage(messageId, body),
    remove: (messageId) => void deleteMessage(messageId),
    reload: () => {
      setAttempt((count) => count + 1);
    },
  };
}
