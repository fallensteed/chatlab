import type { MessageSendRequest, MessageView } from '@chatlab/contracts';
import { loadChannelScope } from '../../../channels';
import { present, requireAllowed, ServerRuleError, type Caller } from '../../../servers';
import { toMessageView, withAttachments, type MessageRecord } from '../message';
import type { MessagingDependencies, MessagingTransaction } from '../ports';
import { emitTimelineEvent } from './timeline-event';

export interface SendResult {
  message: MessageView;
  /** False when the clientKey was seen before and the stored message is returned. */
  isNew: boolean;
}

/** Whether a repeated request names the body and the attachment set the stored message has. */
function isSameRequest(stored: MessageRecord, request: MessageSendRequest): boolean {
  const storedIds = new Set(stored.attachments.map((attachment) => attachment.id));
  const requestedIds = new Set(request.attachmentIds);
  const isSameSet =
    storedIds.size === requestedIds.size && [...requestedIds].every((id) => storedIds.has(id));
  return stored.body === (request.body ?? null) && isSameSet;
}

/** The answer to a repeated clientKey: the stored message, unless the request differs. */
async function replayStored(
  tx: MessagingTransaction,
  stored: MessageRecord,
  request: MessageSendRequest,
  caller: Caller,
): Promise<SendResult> {
  const [withViews] = await withAttachments(tx.attachments, [stored]);
  const found = present(withViews);
  if (!isSameRequest(found, request)) {
    throw new ServerRuleError(
      'IDEMPOTENCY_CONFLICT',
      'The clientKey was used for another body or attachments',
    );
  }
  return { message: toMessageView(found, caller.userId), isNew: false };
}

/** Attaches the claimed uploads to the new message and returns their views; none ready ends the send. */
async function attachUploads(
  tx: MessagingTransaction,
  created: MessageRecord,
  uploadIds: readonly string[],
  now: Date,
): Promise<MessageRecord['attachments']> {
  if (uploadIds.length === 0) return [];
  const claim = {
    channelId: created.channelId,
    uploaderId: created.authorId,
    uploadIds,
    messageId: created.id,
    now,
  };
  if (!(await tx.attachments.attach(claim))) {
    throw new ServerRuleError('UPLOAD_NOT_READY', 'An attachment is missing or not ready');
  }
  const [withViews] = await withAttachments(tx.attachments, [created]);
  return present(withViews).attachments;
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
    await tx.messages.lockChannel(channelId);
    const stored = await tx.messages.findByClientKey(channelId, caller.userId, request.clientKey);
    if (stored) return replayStored(tx, stored, request, caller);
    const seq = await tx.messages.nextSeq(channelId);
    const created = await tx.messages.insert({
      serverId: present(scope.channel).serverId,
      channelId,
      authorId: caller.userId,
      seq,
      clientKey: request.clientKey,
      body: request.body ?? null,
      now,
    });
    const attachments = await attachUploads(tx, created, request.attachmentIds ?? [], now);
    await emitTimelineEvent(tx, {
      seq,
      type: 'messageCreated',
      message: created,
      actorId: caller.userId,
      at: now,
    });
    return { message: toMessageView({ ...created, attachments }, caller.userId), isNew: true };
  });
}
