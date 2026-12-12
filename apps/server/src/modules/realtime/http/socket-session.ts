import {
  clientFrameSchema,
  type ClientFrame,
  type ErrorCode,
  type RealtimeEvent,
} from '@chatlab/contracts';
import type { FastifyBaseLogger } from 'fastify';
import type { RawData } from 'ws';
import { createUserRateLimiter } from '../../../http/user-rate-limit';
import type { Caller } from '../../servers';
import {
  errorFrame,
  pongFrame,
  readyFrame,
  sessionRevokedFrame,
  type Stamp,
} from '../adapters/event-frames';
import type { Connection, FanOut } from '../adapters/fan-out';
import {
  createSender,
  watchLiveness,
  watchSession,
  type GuardedSocket,
  type Liveness,
} from './socket-guards';

const CLOSE_INTERNAL_ERROR = 1011;
const CLOSE_SESSION_ENDED = 4401;

export interface SessionDependencies {
  fanOut: FanOut;
  framesPerMinute: number;
  now: () => Date;
  stamp: (at?: Date) => Stamp;
  connectionId: string;
  sessionId: string;
  /** False once the session is ended or timed out. */
  isSessionUsable: (sessionId: string) => Promise<boolean>;
}

/** A message arrives as one buffer, or as a list of buffers when the client fragmented it. */
function rawText(data: RawData): string {
  return new TextDecoder().decode(Array.isArray(data) ? Buffer.concat(data) : data);
}

function parseFrame(data: RawData): ClientFrame | null {
  let json: unknown;
  try {
    json = JSON.parse(rawText(data));
  } catch {
    return null;
  }
  const parsed = clientFrameSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** The part of a `ws` socket a session listens to; also what `createSender` and liveness use. */
export interface SessionSocket extends GuardedSocket {
  on(event: 'message', listener: (data: RawData) => void): unknown;
  on(event: 'pong' | 'close', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

/** Answers one parsed client frame. */
function createFrameHandler(
  socket: SessionSocket,
  log: FastifyBaseLogger,
  deps: SessionDependencies,
  send: (frame: RealtimeEvent) => void,
): (frame: ClientFrame) => void {
  const { fanOut, connectionId } = deps;
  return (frame) => {
    if (frame.type === 'ping') send(pongFrame(deps.stamp(), frame.nonce));
    else if (frame.type === 'unsubscribe') fanOut.unsubscribe(connectionId, frame.channelIds);
    else if (frame.type === 'subscribe') {
      fanOut.subscribe(connectionId, frame.channels).catch((error: unknown) => {
        log.error({ err: error }, 'subscribe failed');
        socket.close(CLOSE_INTERNAL_ERROR, 'internal error');
      });
    }
    // typing signals arrive with P4-8
  };
}

/** Counts, parses and answers each message of a socket. */
function createMessageListener(
  handle: (frame: ClientFrame) => void,
  send: (frame: RealtimeEvent) => void,
  liveness: Liveness,
  requestId: string,
  deps: SessionDependencies,
): (data: RawData) => void {
  const frameLimiter = createUserRateLimiter({
    limitPerMinute: deps.framesPerMinute,
    now: deps.now,
  });
  const refuse = (code: ErrorCode, message: string): void => {
    send(errorFrame(deps.stamp(), code, message, requestId));
  };
  return (data) => {
    liveness.heardFromClient();
    try {
      frameLimiter.hit(deps.connectionId);
    } catch {
      refuse('RATE_LIMITED', 'Too many frames');
      return;
    }
    const frame = parseFrame(data);
    if (frame) handle(frame);
    else refuse('VALIDATION_FAILED', 'Frame could not be parsed');
  };
}

function connectionOf(
  socket: SessionSocket,
  caller: Caller,
  send: (frame: RealtimeEvent) => void,
  deps: SessionDependencies,
): Connection {
  const close = (code: number, reason: string): void => {
    socket.close(code, reason);
  };
  return { id: deps.connectionId, caller, sessionId: deps.sessionId, send, close };
}

/** Runs one open socket: sends `ready`, answers its frames, enforces limits, cleans up on close. */
export function serveSocket(
  socket: SessionSocket,
  caller: Caller,
  requestId: string,
  log: FastifyBaseLogger,
  deps: SessionDependencies,
): void {
  const send = createSender(socket);
  const liveness = watchLiveness(socket, deps.now);
  const handle = createFrameHandler(socket, log, deps, send);

  const stopWatchingSession = watchSession({
    isUsable: () => deps.isSessionUsable(deps.sessionId),
    onExpired: () => {
      send(sessionRevokedFrame(deps.stamp(), 'expired'));
      socket.close(CLOSE_SESSION_ENDED, 'session ended');
    },
    onError: (error) => {
      log.warn({ err: error }, 'session check failed');
    },
  });

  deps.fanOut.attach(connectionOf(socket, caller, send, deps));
  send(readyFrame(deps.stamp(), caller.userId));
  socket.on('message', createMessageListener(handle, send, liveness, requestId, deps));
  socket.on('pong', liveness.heardFromClient);
  socket.on('error', (error) => {
    log.warn({ err: error }, 'socket error');
  });
  socket.on('close', () => {
    liveness.stop();
    stopWatchingSession();
    deps.fanOut.detach(deps.connectionId);
  });
}
