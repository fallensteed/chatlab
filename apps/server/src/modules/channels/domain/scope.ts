import { loadServerScope, type Facts, type ScopeReader } from '../../servers';
import type { ChannelRecord, ChannelScopeReader } from './ports';

/** The channel as stored (null when absent) with the facts `authorize` reads. */
export interface ChannelScope {
  channel: ChannelRecord | null;
  facts: Facts;
}

interface ChannelScopeSources {
  servers: ScopeReader;
  channels: ChannelScopeReader;
}

/**
 * Loads the channel, its server, the caller's Membership and ChannelMember presence.
 * A missing, deleted, foreign-server or hidden private channel all end in the same
 * NOT_FOUND once `authorize` reads these facts.
 */
export async function loadChannelScope(
  sources: ChannelScopeSources,
  channelId: string,
  userId: string,
): Promise<ChannelScope> {
  const channel = await sources.channels.findChannel(channelId);
  if (!channel) return { channel: null, facts: {} };
  const serverScope = await loadServerScope(sources.servers, channel.serverId, userId);
  const callerIsMember = await sources.channels.isChannelMember(channelId, userId);
  const facts: Facts = {
    ...serverScope.facts,
    channel: {
      deleted: channel.deletedAt !== null,
      visibility: channel.visibility,
      callerIsMember,
    },
  };
  return { channel, facts };
}
