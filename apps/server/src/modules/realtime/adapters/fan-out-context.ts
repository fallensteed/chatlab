import type { RealtimeEvent } from '@chatlab/contracts';
import type { ReadStateReader } from '../../channels';
import type { TimelineReader } from '../../messaging';
import type { Caller } from '../../servers';
import type { Subscriptions } from '../domain/subscriptions';
import type { ChannelAccessChecker } from './channel-access';
import type { ServerEventSource } from './server-events-source';
import type { Stamp } from './event-frames';

/** One open socket as the fan-out sees it. */
export interface Connection {
  id: string;
  caller: Caller;
  sessionId: string;
  send(frame: RealtimeEvent): void;
  /** Closes the socket with a WebSocket close code. */
  close(code: number, reason: string): void;
}

export interface FanOutOptions {
  timeline: TimelineReader;
  access: ChannelAccessChecker;
  serverEvents: ServerEventSource;
  readState: ReadStateReader;
  maxReplay: number;
  maxSubscriptions: number;
  /** Fresh envelope identity for each frame. */
  stamp: (at?: Date) => Stamp;
}

/** What the fan-out steps share: who is connected, who listens where, how far each channel got. */
export interface FanOutContext {
  options: FanOutOptions;
  connections: Map<string, Connection>;
  subscriptions: Subscriptions;
  /** Per channel, the last seq already sent to its subscribers; absent when nobody listens. */
  fannedOutSeq: Map<string, number>;
}
