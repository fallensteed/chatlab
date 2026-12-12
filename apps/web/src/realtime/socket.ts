import { realtimeEventSchema } from '@chatlab/contracts';
import type { ClientFrame, RealtimeEvent } from '@chatlab/contracts';

const BACKOFF_START_MS = 1000;
const BACKOFF_CAP_MS = 30_000;
const SOCKET_OPEN = 1;

/** Full-jitter reconnect delay: random up to 1 s doubling per attempt, capped at 30 s. */
export function backoffDelay(attempt: number, random: number): number {
  return random * Math.min(BACKOFF_CAP_MS, BACKOFF_START_MS * 2 ** attempt);
}

export type SocketLike = {
  readyState: number;
  send: (data: string) => void;
  close: () => void;
  onmessage: ((message: MessageEvent<unknown>) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
};

export type ConnectionStatus = 'connecting' | 'online' | 'offline';

export type RealtimeClientOptions = Readonly<{
  createSocket: () => SocketLike;
  onEvent: (event: RealtimeEvent) => void;
  onStatus: (status: ConnectionStatus) => void;
  random?: () => number;
}>;

export type RealtimeClient = Readonly<{
  send: (frame: ClientFrame) => void;
  stop: () => void;
}>;

function parseEvent(data: unknown): RealtimeEvent | null {
  if (typeof data !== 'string') return null;
  try {
    const parsed = realtimeEventSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function messageHandler(
  onEvent: (event: RealtimeEvent) => void,
  onReady: () => void,
): (message: MessageEvent<unknown>) => void {
  return (message) => {
    const event = parseEvent(message.data);
    if (event === null) return;
    if (event.type === 'ready') onReady();
    onEvent(event);
  };
}

/** Keeps one WebSocket open, reconnecting with backoff; frames that fail the schema are ignored. */
export function startRealtimeClient(options: RealtimeClientOptions): RealtimeClient {
  const random = options.random ?? Math.random;
  let attempt = 0;
  let socket: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isStopped = false;

  const onReady = (): void => {
    attempt = 0;
    options.onStatus('online');
  };

  const connect = (): void => {
    options.onStatus('connecting');
    const current = options.createSocket();
    socket = current;
    current.onmessage = messageHandler(options.onEvent, onReady);
    current.onclose = () => {
      if (isStopped) return;
      socket = null;
      options.onStatus('offline');
      timer = setTimeout(connect, backoffDelay(attempt, random()));
      attempt += 1;
    };
  };
  connect();

  return {
    send: (frame) => {
      if (socket?.readyState === SOCKET_OPEN) socket.send(JSON.stringify(frame));
    },
    stop: () => {
      isStopped = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}
