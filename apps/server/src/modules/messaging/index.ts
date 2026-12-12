// The messaging module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { Database, Queryable } from '../../db/client';
import type { RealtimeBus } from '../realtime';
import type { SessionHook, SessionOf } from '../servers';
import { createTimelineReader } from './adapters/timeline-reader';
import { createTransactionRunner } from './adapters/transaction';
import type { TimelineReader } from './domain/ports';
import { registerMessageRoutes } from './http/messages';

export { channelEvent, message, readState } from './adapters/schema';
export { toMessageView, type MessageRecord, type TimelineEventType } from './domain/message';
export type { TimelineEvent, TimelineReader } from './domain/ports';

export interface MessagingOptions {
  bus: RealtimeBus<Queryable>;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  now?: () => Date;
}

export interface Messaging {
  registerRoutes(app: FastifyInstance): void;
  timeline: TimelineReader;
}

/** Wires the message use cases to the database and the bus and registers their routes. */
export function createMessaging(db: Database, options: MessagingOptions): Messaging {
  const messaging = {
    inTransaction: createTransactionRunner(db, options.bus),
    now: options.now ?? (() => new Date()),
  };
  return {
    registerRoutes: (app) => {
      registerMessageRoutes(app, {
        messaging,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
      });
    },
    timeline: createTimelineReader(db),
  };
}
