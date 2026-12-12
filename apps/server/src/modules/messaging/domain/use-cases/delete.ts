import { auditOf, type Caller } from '../../../servers';
import type { MessagingDependencies } from '../ports';
import { authorizeOnMessage, lockAndReload } from './access';
import { emitTimelineEvent } from './timeline-event';

/**
 * Tombstones a message (`message.delete`). Deleting a deleted message changes nothing.
 * A moderator deleting another user's message is audited by ids only, never the text.
 */
export function deleteMessage(
  deps: MessagingDependencies,
  caller: Caller,
  messageId: string,
): Promise<void> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const found = await authorizeOnMessage(tx, caller, 'message.delete', messageId);
    const current = await lockAndReload(tx, found);
    if (current.state === 'deleted') return;
    const seq = await tx.messages.nextSeq(current.channelId);
    const deleted = await tx.messages.applyDelete(messageId, caller.userId, now);
    await tx.attachments.expireForMessage(messageId, now);
    await emitTimelineEvent(tx, {
      seq,
      type: 'messageDeleted',
      message: deleted,
      actorId: caller.userId,
      at: now,
    });
    if (current.authorId === caller.userId) return;
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId: current.serverId,
        action: 'message.delete',
        targetType: 'message',
        targetId: current.id,
        channelId: current.channelId,
        before: { authorId: current.authorId },
      }),
    );
  });
}
