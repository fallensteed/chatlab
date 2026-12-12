// The channels module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client';
import { createUserRateLimiter } from '../../http/user-rate-limit';
import type { MembershipEndedHook, SessionHook, SessionOf } from '../servers';
import { createChannelRepo } from './adapters/channel-repo';
import { createTransactionRunner } from './adapters/transaction';
import { registerChannelRoutes } from './http/channels';

export { channel, channelMember } from './adapters/schema';
export { loadChannelScope, type ChannelScope } from './domain/scope';

export interface ChannelsOptions {
  requireSession: SessionHook;
  sessionOf: SessionOf;
  /** Creating or renaming channels per user per minute. */
  channelWriteRateLimitPerMinute: number;
  now?: () => Date;
}

export interface Channels {
  registerRoutes(app: FastifyInstance): void;
  /** Servers calls it when a Membership ends, so private-channel grants end with it. */
  membershipEndedHook: MembershipEndedHook;
}

/** Wires the channel use cases to the database and registers their routes. */
export function createChannels(db: Database, options: ChannelsOptions): Channels {
  const now = options.now ?? (() => new Date());
  const channels = { inTransaction: createTransactionRunner(db), now };
  const writeLimiter = createUserRateLimiter({
    limitPerMinute: options.channelWriteRateLimitPerMinute,
    now,
  });
  return {
    registerRoutes: (app) => {
      registerChannelRoutes(app, {
        channels,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
        writeLimiter,
      });
    },
    membershipEndedHook: {
      membershipEnded: (tx, serverId, userId) =>
        createChannelRepo(tx).deleteMemberships(serverId, userId),
    },
  };
}
