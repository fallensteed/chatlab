import type { MessageSendRequest, MessageView } from '@chatlab/contracts';
import { loadChannelScope } from '../../../channels';
import { present, requireAllowed, ServerRuleError, type Caller } from '../../../servers';
import { toMessageView, type MessageRecord } from '../message';
import type { MessagingDependencies } from '../ports';
import { emitTimelineEvent } from './timeline-event';

export interface SendResult {
  message: MessageView;
  /** False when the clientKey was seen before and the stored message is returned. */
  isNew: boolean;
}

/** The answer to a repeated clientKey: the stored message, unless the body differs. */
function replayStored(stored: MessageRecord, body: string, caller: Caller): SendResult {
  if (stored.body !== body) {
    throw new ServerRuleError('IDEMPOTENCY_CONFLICT', 'The clientKey was used for another body');
  }
  return { message: toMessageView(stored, caller.userId), isNew: false };
}

/** Sends a message, or returns the stored one when the same clientKey comes again (`message.send`). */
export function sendMessage(
  deps: MessagingDependencies,
  caller: Caller,
  channelId: string,
  request: MessageSendRequest,
): Promise<SendResult> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'message.send', scope.facts);
    const { body } = request;
    // A message without a body has attachments (the contract insists); none can be ready before Phase 5.
    if (body === undefined || request.attachmentIds?.length) {
      throw new ServerRuleError('UPLOAD_NOT_READY', 'Attachments are not ready');
    }
    await tx.messages.lockChannel(channelId);
    const stored = await tx.messages.findByClientKey(channelId, caller.userId, request.clientKey);
    if (stored) return replayStored(stored, body, caller);
    const seq = await tx.messages.nextSeq(channelId);
    const created = await tx.messages.insert({
      serverId: present(scope.channel).serverId,
      channelId,
      authorId: caller.userId,
      seq,
      clientKey: request.clientKey,
      body,
      now,
    });
    await emitTimelineEvent(tx, {
      seq,
      type: 'messageCreated',
      message: created,
      actorId: caller.userId,
      at: now,
    });
    return { message: toMessageView(created, caller.userId), isNew: true };
  });
}
