// The channels module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Queryable } from '../../db/client';
import { createUserRateLimiter } from '../../http/user-rate-limit';
import type { RealtimeBus } from '../realtime';
import type { MembershipEndedHook, SessionHook, SessionOf } from '../servers';
import { createChannelRepo } from './adapters/channel-repo';
import { channel, channelMember } from './adapters/schema';
import { createTransactionRunner } from './adapters/transaction';
import { registerChannelMemberRoutes } from './http/channel-members';
import { registerChannelRoutes } from './http/channels';
import type { ChannelRouteDependencies } from './http/route-support';
import type { ChannelScopeReader, ReadStateReader } from './domain/ports';

export { channel, channelMember };
export { loadChannelScope, type ChannelScope } from './domain/scope';
export { toChannelView } from './domain/use-cases/manage-channels';
export type { ChannelScopeReader, ReadProgress, ReadStateReader } from './domain/ports';

/** The read-only channel facts other modules need for permission checks. */
export function createChannelScopeReader(handle: Queryable): ChannelScopeReader {
  const repo = createChannelRepo(handle);
  return {
    findChannel: (channelId) => repo.findChannel(channelId),
    isChannelMember: (channelId, userId) => repo.isChannelMember(channelId, userId),
  };
}

export interface ChannelsOptions {
  requireSession: SessionHook;
  sessionOf: SessionOf;
  /** Creating or renaming channels per user per minute. */
  channelWriteRateLimitPerMinute: number;
  /** Where `channel.list` gets lastReadSeq and unreadCount; messaging implements it. */
  readState: ReadStateReader;
  /** Carries the channel events of ADR-019 item 4. */
  bus: RealtimeBus<Queryable>;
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
  const channels = {
    inTransaction: createTransactionRunner(db, options.bus),
    readState: options.readState,
    now,
  };
  const writeLimiter = createUserRateLimiter({
    limitPerMinute: options.channelWriteRateLimitPerMinute,
    now,
  });
  return {
    registerRoutes: (app) => {
      const routeDeps: ChannelRouteDependencies = {
        channels,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
        writeLimiter,
      };
      registerChannelRoutes(app, routeDeps);
      registerChannelMemberRoutes(app, routeDeps);
    },
    membershipEndedHook: {
      membershipEnded: (tx, serverId, userId) =>
        createChannelRepo(tx).deleteMemberships(serverId, userId),
    },
  };
}

/**
 * The channel ids whose audit entries a server admin may read: public channels (deleted or not)
 * and private ones the user is a ChannelMember of (permissions.md#audit-row-filter).
 */
export function auditVisibleChannelIds(serverId: string, userId: string): SQL {
  const isMember = sql`exists (select 1 from ${channelMember} where ${channelMember.channelId} = ${channel.id} and ${channelMember.userId} = ${userId})`;
  return sql`select ${channel.id} from ${channel} where ${channel.serverId} = ${serverId} and (${channel.visibility} = 'public' or ${isMember})`;
}
