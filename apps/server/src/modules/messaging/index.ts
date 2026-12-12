// The messaging module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { Database, Queryable } from '../../db/client';
import type { RealtimeBus } from '../realtime';
import type { SessionHook, SessionOf } from '../servers';
import { createUserRateLimiter } from '../../http/user-rate-limit';
import { createTimelineReader } from './adapters/timeline-reader';
import { createTransactionRunner } from './adapters/transaction';
import type { TimelineReader } from './domain/ports';
import { registerMessageRoutes } from './http/messages';
import { registerReadStateRoutes } from './http/read-state';

export { channelEvent, message, readState } from './adapters/schema';
export { toMessageView, type MessageRecord, type TimelineEventType } from './domain/message';
export { createReadStateReader } from './adapters/read-state-repo';
export type { TimelineEvent, TimelineReader } from './domain/ports';

export interface MessagingOptions {
  bus: RealtimeBus<Queryable>;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  /** message.send per user per minute. */
  sendRateLimitPerMinute: number;
  now?: () => Date;
}

export interface Messaging {
  registerRoutes(app: FastifyInstance): void;
  timeline: TimelineReader;
}

/** Wires the message use cases to the database and the bus and registers their routes. */
export function createMessaging(db: Database, options: MessagingOptions): Messaging {
  const now = options.now ?? (() => new Date());
  const messaging = { inTransaction: createTransactionRunner(db, options.bus), now };
  const sendLimiter = createUserRateLimiter({
    limitPerMinute: options.sendRateLimitPerMinute,
    now,
  });
  return {
    registerRoutes: (app) => {
      const routeDeps = {
        messaging,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
      };
      registerMessageRoutes(app, { ...routeDeps, sendLimiter });
      registerReadStateRoutes(app, routeDeps);
    },
    timeline: createTimelineReader(db),
  };
}
