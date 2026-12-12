import type { ChannelListResponse, ChannelReorderRequest } from '@chatlab/contracts';
import {
  auditOf,
  loadServerScope,
  requireAllowed,
  ServerRuleError,
  type Caller,
} from '../../../servers';
import { reorderPositions } from '../order';
import type { ChannelsDependencies } from '../ports';
import { toChannelList } from './manage-channels';

/** Puts the channels the caller can see in a new order (`channel.reorder`). */
export function reorderChannels(
  deps: ChannelsDependencies,
  caller: Caller,
  serverId: string,
  request: ChannelReorderRequest,
): Promise<ChannelListResponse> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'channel.reorder', scope.facts);
    await tx.channels.lockServerChannels(serverId);
    const visible = await tx.channels.listVisible(serverId, caller.userId);
    const placed = reorderPositions(visible, request.channelIds);
    if (!placed) {
      throw new ServerRuleError('CONFLICT', 'The list must hold every channel you can see once');
    }
    for (const item of placed) await tx.channels.setPosition(item.id, item.position, now);
    // Private channel ids stay out of the audit entry: it names no private channel (permissions.md).
    const publicIds = request.channelIds.filter(
      (id) => visible.find((channel) => channel.id === id)?.visibility === 'public',
    );
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'channel.reorder',
        targetType: 'server',
        targetId: serverId,
        after: { publicChannelIds: publicIds },
      }),
    );
    await tx.publish({ scope: 'server', type: 'channelOrderChanged', serverId });
    const byId = new Map(visible.map((channel) => [channel.id, channel]));
    return toChannelList(
      deps,
      caller.userId,
      request.channelIds.flatMap((id) => byId.get(id) ?? []),
    );
  });
}
