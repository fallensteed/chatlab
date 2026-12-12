import type {
  ChannelCreateRequest,
  ChannelListResponse,
  ChannelUpdateRequest,
  ChannelView,
} from '@chatlab/contracts';
import {
  auditOf,
  loadServerScope,
  present,
  requireAllowed,
  ServerRuleError,
  type AuditWrite,
  type Caller,
} from '../../../servers';
import type {
  ChannelRecord,
  ChannelsDependencies,
  ChannelsTransaction,
  ReadProgress,
} from '../ports';
import { loadChannelScope } from '../scope';

const MAX_LIVE_CHANNELS = 500; // ADR-018 item 7

/** The public shape of a channel; it carries no position. */
export function toChannelView(channel: ChannelRecord): ChannelView {
  return {
    id: channel.id,
    name: channel.name,
    topic: channel.topic,
    visibility: channel.visibility,
    lastSeq: channel.lastSeq,
  };
}

const NOTHING_READ: ReadProgress = { lastReadSeq: 0, unreadCount: 0 };

/** Lists channels in the given order with the caller's read progress on each. */
export async function toChannelList(
  deps: ChannelsDependencies,
  userId: string,
  channels: ChannelRecord[],
): Promise<ChannelListResponse> {
  const progress = await deps.readState.progressIn(
    userId,
    channels.map((channel) => channel.id),
  );
  return {
    items: channels.map((channel) => ({
      ...toChannelView(channel),
      ...(progress.get(channel.id) ?? NOTHING_READ),
    })),
  };
}

/** A private channel's audit entry names only its id, so it never leaks a name or topic. */
function channelAudit(
  caller: Caller,
  now: Date,
  channel: ChannelRecord,
  action: string,
  detail: { before?: unknown; after?: unknown },
): AuditWrite {
  const isPrivate = channel.visibility === 'private';
  return auditOf(caller, now, {
    serverId: channel.serverId,
    action,
    targetType: 'channel',
    targetId: channel.id,
    channelId: channel.id,
    ...(!isPrivate && detail),
  });
}

/** Publishes a server-scope reference for one channel; receivers are decided at delivery. */
export function publishChannelEvent(
  tx: ChannelsTransaction,
  type: string,
  channel: Pick<ChannelRecord, 'id' | 'serverId'>,
  userId?: string,
): Promise<void> {
  return tx.publish({
    scope: 'server',
    type,
    serverId: channel.serverId,
    channelId: channel.id,
    ...(userId !== undefined && { userId }),
  });
}

const nameTaken = (): ServerRuleError => new ServerRuleError('CONFLICT', 'Channel name is taken');

async function requireFreeName(
  tx: ChannelsTransaction,
  serverId: string,
  name: string,
  exceptChannelId?: string,
): Promise<void> {
  if (await tx.channels.isNameTaken(serverId, name, exceptChannelId)) throw nameTaken();
}

/** Lists the channels the caller can see, in the server's order (`channel.list`). */
export function listChannels(
  deps: ChannelsDependencies,
  caller: Caller,
  serverId: string,
): Promise<ChannelListResponse> {
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'channel.list', scope.facts);
    const visible = await tx.channels.listVisible(serverId, caller.userId);
    return toChannelList(deps, caller.userId, visible);
  });
}

/** Appends a channel to the server; a private channel's creator becomes its first ChannelMember. */
export function createChannel(
  deps: ChannelsDependencies,
  caller: Caller,
  serverId: string,
  request: ChannelCreateRequest,
): Promise<ChannelView> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'channel.create', scope.facts);
    await tx.channels.lockServerChannels(serverId);
    const stats = await tx.channels.liveStats(serverId);
    if (stats.count >= MAX_LIVE_CHANNELS) {
      throw new ServerRuleError('CONFLICT', 'The server has the most channels it may have');
    }
    await requireFreeName(tx, serverId, request.name);
    const created = await tx.channels.insert({
      serverId,
      name: request.name,
      topic: request.topic ?? '',
      visibility: request.visibility,
      position: stats.highestPosition + 1,
      now,
    });
    if (created.visibility === 'private') {
      await tx.channels.addMember({
        channelId: created.id,
        serverId,
        userId: caller.userId,
        addedBy: caller.userId,
        now,
      });
    }
    const after = { name: created.name, topic: created.topic, visibility: created.visibility };
    await tx.recordAudit(channelAudit(caller, now, created, 'channel.create', { after }));
    await publishChannelEvent(tx, 'channelCreated', created);
    return toChannelView(created);
  });
}

/** Renames a channel or changes its topic (`channel.update`). */
export function updateChannel(
  deps: ChannelsDependencies,
  caller: Caller,
  channelId: string,
  request: ChannelUpdateRequest,
): Promise<ChannelView> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'channel.update', scope.facts);
    const current = present(scope.channel);
    await tx.channels.lockServerChannels(current.serverId);
    if (request.name !== undefined) {
      await requireFreeName(tx, current.serverId, request.name, channelId);
    }
    const updated = await tx.channels.update(channelId, request, now);
    const before = { name: current.name, topic: current.topic };
    const after = { name: updated.name, topic: updated.topic };
    await tx.recordAudit(channelAudit(caller, now, updated, 'channel.update', { before, after }));
    await publishChannelEvent(tx, 'channelUpdated', updated);
    return toChannelView(updated);
  });
}

/** Soft-deletes a channel; its name becomes free again (`channel.delete`). */
export function deleteChannel(
  deps: ChannelsDependencies,
  caller: Caller,
  channelId: string,
): Promise<void> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'channel.delete', scope.facts);
    const current = present(scope.channel);
    await tx.channels.softDelete(channelId, now);
    const before = { name: current.name };
    await tx.recordAudit(channelAudit(caller, now, current, 'channel.delete', { before }));
    await publishChannelEvent(tx, 'channelDeleted', current);
  });
}
