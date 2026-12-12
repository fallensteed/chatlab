import type { Queryable } from '../../../db/client';
import { loadChannelScope, createChannelScopeReader } from '../../channels';
import { authorize, createScopeReader, subjectOf, type Caller } from '../../servers';

export type ChannelAccess =
  | { allowed: true; serverId: string; lastSeq: number }
  | { allowed: false; code: 'NOT_FOUND' | 'FORBIDDEN' };

/** Decides `channel.read` from current rows, step 8 (private channels) included. */
export interface ChannelAccessChecker {
  check(caller: Caller, channelId: string): Promise<ChannelAccess>;
}

/** Reads the channel, Membership and ChannelMember rows fresh on every check; caches nothing. */
export function createChannelAccessChecker(handle: Queryable): ChannelAccessChecker {
  const sources = {
    servers: createScopeReader(handle),
    channels: createChannelScopeReader(handle),
  };
  return {
    async check(caller, channelId) {
      const { channel, facts } = await loadChannelScope(sources, channelId, caller.userId);
      const decision = authorize(subjectOf(caller), 'channel.read', facts);
      if (decision.allowed && channel) {
        return { allowed: true, serverId: channel.serverId, lastSeq: channel.lastSeq };
      }
      const isDenied = !decision.allowed && decision.code !== 'NOT_FOUND';
      return { allowed: false, code: isDenied ? 'FORBIDDEN' : 'NOT_FOUND' };
    },
  };
}
