import type {
  ChannelMemberListResponse,
  ChannelMemberView,
  ChannelView,
  PageRequest,
  PrivateChannelListResponse,
} from '@chatlab/contracts';
import {
  auditOf,
  decodeCursor,
  loadServerScope,
  present,
  requireAllowed,
  ServerRuleError,
  toPage,
  type Caller,
} from '../../../servers';
import type {
  ChannelMemberRow,
  ChannelsDependencies,
  ChannelsTransaction,
  PrivateChannelKey,
} from '../ports';
import { loadChannelScope } from '../scope';
import { publishChannelEvent, toChannelView } from './manage-channels';

const MEMBER_KEY_SIZE = 1;
const PRIVATE_KEY_SIZE = 2;

/** `created` tells the route whether to answer 201 (new grant) or 200 (already granted). */
export interface Granted<View> {
  view: View;
  created: boolean;
}

const lookahead = (limit: number): number => limit + 1;
const notFound = (what: string): ServerRuleError => new ServerRuleError('NOT_FOUND', what);

function toMemberView(row: ChannelMemberRow): ChannelMemberView {
  return {
    userId: row.userId,
    displayName: row.displayName,
    addedBy: row.addedBy,
    addedAt: row.addedAt.toISOString(),
  };
}

function privateKeyAfter(cursor: string | undefined): PrivateChannelKey | undefined {
  const key = decodeCursor(cursor, PRIVATE_KEY_SIZE);
  const [name, id] = key ?? [];
  return name === undefined || id === undefined ? undefined : { name, id };
}

/** Lists the ChannelMembers of a private channel by user id (`channelMember.list`). */
export function listChannelMembers(
  deps: ChannelsDependencies,
  caller: Caller,
  channelId: string,
  page: PageRequest,
): Promise<ChannelMemberListResponse> {
  const after = decodeCursor(page.cursor, MEMBER_KEY_SIZE)?.[0];
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'channelMember.list', scope.facts);
    const rows = await tx.channels.listMembers(channelId, { after, limit: lookahead(page.limit) });
    return toPage(rows, page.limit, toMemberView, (row) => [row.userId]);
  });
}

async function grant(
  tx: ChannelsTransaction,
  caller: Caller,
  now: Date,
  channel: { id: string; serverId: string },
  userId: string,
  action: string,
): Promise<boolean> {
  const isNew = await tx.channels.addMember({
    channelId: channel.id,
    serverId: channel.serverId,
    userId,
    addedBy: caller.userId,
    now,
  });
  if (isNew) {
    const audit = {
      serverId: channel.serverId,
      action,
      targetType: 'channel',
      targetId: channel.id,
      channelId: channel.id,
    };
    await tx.recordAudit(auditOf(caller, now, { ...audit, after: { userId } }));
    await publishChannelEvent(tx, 'channelMemberAdded', channel, userId);
  }
  return isNew;
}

/** Gives an active server member access to a private channel (`channelMember.add`). */
export function addChannelMember(
  deps: ChannelsDependencies,
  caller: Caller,
  channelId: string,
  targetUserId: string,
): Promise<Granted<ChannelMemberView>> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    const target =
      scope.channel && (await tx.servers.findMembership(scope.channel.serverId, targetUserId));
    const guarded = {
      ...scope.facts,
      guards: { targetIsActiveMember: target ? target.state === 'active' : false },
    };
    requireAllowed(caller, 'channelMember.add', guarded);
    const channel = present(scope.channel);
    const created = await grant(tx, caller, now, channel, targetUserId, 'channelMember.add');
    const row = present(await tx.channels.findMember(channelId, targetUserId));
    return { view: toMemberView(row), created };
  });
}

/** Ends another member's access, within the rank guard (`channelMember.remove`). */
export function removeChannelMember(
  deps: ChannelsDependencies,
  caller: Caller,
  channelId: string,
  targetUserId: string,
): Promise<void> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const base = await loadChannelScope(tx, channelId, caller.userId);
    // A missing channel is denied before anything reads it, worded like a missing member.
    if (!base.channel) requireAllowed(caller, 'channelMember.list', base.facts);
    const channel = present(base.channel);
    const targetMembership = await tx.servers.findMembership(channel.serverId, targetUserId);
    const facts = {
      ...base.facts,
      guards: {
        targetIsCaller: targetUserId === caller.userId,
        ...(targetMembership && { targetRole: targetMembership.role }),
      },
    };
    if (!(await tx.channels.findMember(channelId, targetUserId))) {
      // The rank guard cannot judge a missing target; callers who can see the members get NOT_FOUND.
      requireAllowed(caller, 'channelMember.list', facts);
      throw notFound('Channel member not found');
    }
    requireAllowed(caller, 'channelMember.remove', facts);
    await tx.channels.removeMember(channelId, targetUserId);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId: channel.serverId,
        action: 'channelMember.remove',
        targetType: 'channel',
        targetId: channelId,
        channelId,
        before: { userId: targetUserId },
      }),
    );
    await publishChannelEvent(tx, 'channelMemberRemoved', channel, targetUserId);
  });
}

/** The caller gives up their own access; the last member may leave (`channelMember.leave`). */
export function leaveChannel(
  deps: ChannelsDependencies,
  caller: Caller,
  channelId: string,
): Promise<void> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'channelMember.leave', scope.facts);
    const channel = present(scope.channel);
    await tx.channels.removeMember(channelId, caller.userId);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId: channel.serverId,
        action: 'channelMember.leave',
        targetType: 'channel',
        targetId: channelId,
        channelId,
      }),
    );
    await publishChannelEvent(tx, 'channelMemberRemoved', channel, caller.userId);
  });
}

/** Lists private channels by name for the server owner, without topics or member names. */
export function listPrivateChannels(
  deps: ChannelsDependencies,
  caller: Caller,
  serverId: string,
  page: PageRequest,
): Promise<PrivateChannelListResponse> {
  const after = privateKeyAfter(page.cursor);
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'privateChannel.list', scope.facts);
    const rows = await tx.channels.listPrivate(serverId, { after, limit: lookahead(page.limit) });
    return toPage(
      rows,
      page.limit,
      (row) => row,
      (row) => [row.name, row.id],
    );
  });
}

/** The owner gives themself access to a private channel of their server (`privateChannel.join`). */
export function joinPrivateChannel(
  deps: ChannelsDependencies,
  caller: Caller,
  serverId: string,
  channelId: string,
): Promise<Granted<ChannelView>> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'privateChannel.join', scope.facts);
    const channel = await tx.channels.findChannel(channelId);
    const isJoinable =
      channel?.serverId === serverId &&
      channel.visibility === 'private' &&
      channel.deletedAt === null;
    if (!isJoinable) throw notFound('Channel not found');
    const created = await grant(tx, caller, now, channel, caller.userId, 'privateChannel.join');
    return { view: toChannelView(channel), created };
  });
}
