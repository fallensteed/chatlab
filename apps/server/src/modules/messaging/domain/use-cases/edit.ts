import type { MessageEditRequest, MessageView } from '@chatlab/contracts';
import { present, ServerRuleError, type Caller } from '../../../servers';
import { toMessageView, withAttachments } from '../message';
import type { MessagingDependencies } from '../ports';
import { authorizeOnMessage, lockAndReload } from './access';
import { emitTimelineEvent } from './timeline-event';

/** Replaces the body of the caller's own message; it takes a seq even if the text is unchanged (`message.editOwn`). */
export function editMessage(
  deps: MessagingDependencies,
  caller: Caller,
  messageId: string,
  request: MessageEditRequest,
): Promise<MessageView> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const found = await authorizeOnMessage(tx, caller, 'message.editOwn', messageId);
    const current = await lockAndReload(tx, found);
    if (current.state === 'deleted')
      throw new ServerRuleError('CONFLICT', 'The message is deleted');
    const seq = await tx.messages.nextSeq(current.channelId);
    const edited = await tx.messages.applyEdit(messageId, request.body, now);
    await emitTimelineEvent(tx, {
      seq,
      type: 'messageEdited',
      message: edited,
      actorId: caller.userId,
      at: now,
    });
    const [withViews] = await withAttachments(tx.attachments, [edited]);
    return toMessageView(present(withViews), caller.userId);
  });
}
