import type { RealtimeEvent } from '@chatlab/contracts';

const WS_OPEN = 1;
const CLOSE_SLOW_CONSUMER = 1013;
export const MAX_BUFFERED_BYTES = 1024 * 1024;
export const PING_INTERVAL_MS = 30_000;
export const SILENCE_LIMIT_MS = 75_000;

/** The part of a `ws` socket the guards use. */
export interface GuardedSocket {
  readyState: number;
  bufferedAmount: number;
  send(text: string): void;
  close(code?: number, reason?: string): void;
  ping(): void;
  terminate(): void;
}

/** Sends frames; a client that lets 1 MiB pile up is closed with 1013 and resumes later. */
export function createSender(socket: GuardedSocket): (frame: RealtimeEvent) => void {
  return (frame) => {
    if (socket.readyState !== WS_OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      socket.close(CLOSE_SLOW_CONSUMER, 'send buffer full');
      return;
    }
    socket.send(JSON.stringify(frame));
  };
}

export interface Liveness {
  /** Call on any sign of life from the client: a frame or a pong. */
  heardFromClient: () => void;
  stop(): void;
}

/**
 * Pings every 30 s and drops a socket that has been silent for 75 s. The check runs on
 * the ping tick, so a dead socket goes at the first tick past the limit.
 */
export function watchLiveness(socket: GuardedSocket, now: () => Date): Liveness {
  let lastHeardAt = now().getTime();
  const timer = setInterval(() => {
    if (now().getTime() - lastHeardAt >= SILENCE_LIMIT_MS) {
      socket.terminate();
      return;
    }
    socket.ping();
  }, PING_INTERVAL_MS);
  return {
    heardFromClient: () => {
      lastHeardAt = now().getTime();
    },
    stop: () => {
      clearInterval(timer);
    },
  };
}

export interface SessionWatch {
  isUsable: () => Promise<boolean>;
  onExpired: () => void;
  onError: (error: unknown) => void;
}

/** On every heartbeat tick, asks whether the session still lives; stops at the first no. Returns the stop function. */
export function watchSession(watch: SessionWatch): () => void {
  const timer = setInterval(() => {
    watch
      .isUsable()
      .then((isUsable) => {
        if (isUsable) return;
        clearInterval(timer);
        watch.onExpired();
      })
      .catch(watch.onError);
  }, PING_INTERVAL_MS);
  return () => {
    clearInterval(timer);
  };
}
