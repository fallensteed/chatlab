import type { ReadStateUpdateRequest, ReadStateUpdateResponse } from '@chatlab/contracts';
import { loadChannelScope } from '../../../channels';
import { present, requireAllowed, ServerRuleError, type Caller } from '../../../servers';
import type { MessagingDependencies } from '../ports';

/** Moves the caller's read position forward and tells their other sessions (`readState.update`). */
export function updateReadState(
  deps: MessagingDependencies,
  caller: Caller,
  channelId: string,
  request: ReadStateUpdateRequest,
): Promise<ReadStateUpdateResponse> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'readState.update', scope.facts);
    const { serverId, lastSeq } = present(scope.channel);
    if (request.lastReadSeq > lastSeq) {
      throw new ServerRuleError('VALIDATION_FAILED', 'lastReadSeq is beyond the channel');
    }
    const target = { serverId, channelId, userId: caller.userId, now };
    const moved = await tx.readState.advance({ ...target, lastReadSeq: request.lastReadSeq });
    if (moved) {
      await tx.publish({
        scope: 'user',
        type: 'readStateUpdated',
        serverId,
        channelId,
        userId: caller.userId,
      });
    }
    const progress = (await tx.readState.progressIn(caller.userId, [channelId])).get(channelId);
    return present(progress);
  });
}
