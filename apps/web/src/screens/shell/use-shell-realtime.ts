import { useEffect, useRef } from 'react';
import { announceListsStale, announceMembersStale } from '../../realtime/lists-stale-signal';
import { startRealtimeClient } from '../../realtime/socket';
import type { RealtimeClient } from '../../realtime/socket';
import { isMemberEvent, reactionTo } from '../../realtime/shell-events';
import { navigate } from '../../router';

type ShellRealtimeInput = Readonly<{
  userId: string;
  serverId: string;
  channelId: string | undefined;
  channelIds: readonly string[];
}>;

const socketUrl = (): string =>
  `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/ws`;

/** One socket per open server: subscribes to every channel so lists and badges stay fresh. */
export function useShellRealtime(input: ShellRealtimeInput): void {
  const latest = useRef(input);
  latest.current = input;
  const client = useRef<RealtimeClient | null>(null);
  const isOnline = useRef(false);
  const subscribeAll = (): void => {
    const channels = latest.current.channelIds.map((channelId) => ({ channelId, lastSeq: null }));
    if (isOnline.current && channels.length > 0)
      client.current?.send({ type: 'subscribe', channels });
  };

  useEffect(() => {
    client.current = startRealtimeClient({
      createSocket: () => new WebSocket(socketUrl()),
      onStatus: (status) => {
        isOnline.current = status === 'online';
      },
      onEvent: (event) => {
        if (event.type === 'ready') subscribeAll();
        if (isMemberEvent(event, latest.current)) announceMembersStale();
        const reaction = reactionTo(event, latest.current);
        if (reaction === 'leave') navigate('/');
        else if (reaction === 'refresh') announceListsStale();
      },
    });
    return () => {
      client.current?.stop();
      isOnline.current = false;
    };
  }, [input.serverId]);

  const idsKey = input.channelIds.join(',');
  useEffect(subscribeAll, [idsKey]);
}
