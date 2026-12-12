// The realtime module's public surface. Other modules may import only this file.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Database, Queryable } from '../../db/client';
import { uuidV7 } from '../../db/uuid-v7';
import type { ReadStateReader } from '../channels';
import type { TimelineReader } from '../messaging';
import type { SessionHook, SessionOf } from '../servers';
import { createChannelAccessChecker } from './adapters/channel-access';
import { createServerEventSource } from './adapters/server-events-source';
import { createFanOut } from './adapters/fan-out';
import type { RealtimeBus, Unsubscribe } from './domain/ports';
import { registerGateway, type GatewayLimits } from './http/gateway';

export { createMemoryBus, type MemoryBus, type MemoryUnitOfWork } from './adapters/memory-bus';
export { createPgBus, type PgBusOptions } from './adapters/pg-bus';
export { notificationSchema, type Notification } from './domain/notification';
export type { BusHandler, RealtimeBus, Unsubscribe } from './domain/ports';

export interface RealtimeOptions {
  bus: RealtimeBus<Queryable>;
  timeline: TimelineReader;
  readState: ReadStateReader;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  /** False once a session is ended or timed out; asked at every heartbeat. */
  isSessionUsable: (sessionId: string) => Promise<boolean>;
  /** The one allowed `Origin` of a WebSocket upgrade. */
  publicOrigin: string;
  limits: GatewayLimits & { maxReplay: number; maxSubscriptions: number };
  now?: () => Date;
}

export interface Realtime {
  registerRoutes(app: FastifyInstance): void;
  /** Starts listening to the bus; the returned function stops it. */
  start(): Promise<Unsubscribe>;
}

/** Wires the WebSocket gateway and the fan-out to the bus, the log and the database. */
export function createRealtime(db: Database, options: RealtimeOptions): Realtime {
  const now = options.now ?? (() => new Date());
  const stamp = (at: Date = now()) => ({ id: uuidV7(at.getTime()), at: at.toISOString() });
  const fanOut = createFanOut({
    timeline: options.timeline,
    access: createChannelAccessChecker(db),
    serverEvents: createServerEventSource(db),
    readState: options.readState,
    maxReplay: options.limits.maxReplay,
    maxSubscriptions: options.limits.maxSubscriptions,
    stamp,
  });
  return {
    registerRoutes: (app) => {
      registerGateway(app, {
        fanOut,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
        publicOrigin: options.publicOrigin,
        limits: options.limits,
        now,
        stamp,
        newConnectionId: randomUUID,
        isSessionUsable: options.isSessionUsable,
      });
    },
    start: () => options.bus.subscribe(fanOut),
  };
}
