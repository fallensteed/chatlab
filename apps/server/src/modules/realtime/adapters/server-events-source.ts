import type { ChannelView, MemberView, ServerView } from '@chatlab/contracts';
import type { Queryable } from '../../../db/client';
import { createChannelScopeReader, toChannelView } from '../../channels';
import { createMemberReader, createScopeReader, toServerView } from '../../servers';

/** The current rows that server-scope delivery reads; nothing is cached between calls. */
export interface ServerEventSource {
  serverView(serverId: string): Promise<ServerView | null>;
  channelView(channelId: string): Promise<ChannelView | null>;
  memberView(serverId: string, userId: string): Promise<MemberView | null>;
  isActiveMember(serverId: string, userId: string): Promise<boolean>;
  /** Any ChannelMember may see a private channel, even one deleted a moment ago; others only public ones. */
  canSeeChannel(channelId: string, userId: string): Promise<boolean>;
  serverOfChannel(channelId: string): Promise<string | null>;
}

/** Reads servers, Memberships and channels through the modules' public readers. */
export function createServerEventSource(handle: Queryable): ServerEventSource {
  const servers = createScopeReader(handle);
  const channels = createChannelScopeReader(handle);
  const members = createMemberReader(handle);
  return {
    async serverView(serverId) {
      const server = await servers.findServer(serverId);
      return server ? toServerView(server) : null;
    },
    async channelView(channelId) {
      const channel = await channels.findChannel(channelId);
      return channel ? toChannelView(channel) : null;
    },
    memberView: (serverId, userId) => members.findActiveMember(serverId, userId),
    async isActiveMember(serverId, userId) {
      return (await servers.findMembership(serverId, userId))?.state === 'active';
    },
    async canSeeChannel(channelId, userId) {
      const channel = await channels.findChannel(channelId);
      if (!channel) return false;
      if (channel.visibility === 'public') return true;
      return channels.isChannelMember(channelId, userId);
    },
    async serverOfChannel(channelId) {
      return (await channels.findChannel(channelId))?.serverId ?? null;
    },
  };
}
