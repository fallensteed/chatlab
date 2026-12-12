import { loadChannelScope } from '../../../channels';
import { present, requireAllowed, ServerRuleError, type Caller } from '../../../servers';
import type { MessageRecord } from '../message';
import type { MessagingTransaction } from '../ports';

/** The text of every refusal, so a hidden message answers exactly like a random id. */
const notAllowed = (actionId: string): string => `Not allowed: ${actionId}`;

/**
 * Loads a message and requires the caller may run `actionId` on it. A missing message,
 * or one in a channel the caller cannot see, ends in the same NOT_FOUND.
 */
export async function authorizeOnMessage(
  tx: MessagingTransaction,
  caller: Caller,
  actionId: string,
  messageId: string,
): Promise<MessageRecord> {
  const message = await tx.messages.findById(messageId);
  if (!message) throw new ServerRuleError('NOT_FOUND', notAllowed(actionId));
  const scope = await loadChannelScope(tx, message.channelId, caller.userId);
  requireAllowed(caller, actionId, {
    ...scope.facts,
    guards: { callerIsAuthor: message.authorId === caller.userId },
  });
  return message;
}

/**
 * Locks the message's channel and reads the message again, so a concurrent edit or delete
 * that committed first is seen before this one takes a seq.
 */
export async function lockAndReload(
  tx: MessagingTransaction,
  message: MessageRecord,
): Promise<MessageRecord> {
  await tx.messages.lockChannel(message.channelId);
  return present(await tx.messages.findById(message.id));
}
