import type { MessageListRequest, MessageListResponse } from '@chatlab/contracts';
import { loadChannelScope } from '../../../channels';
import {
  decodeCursor,
  requireAllowed,
  ServerRuleError,
  toPage,
  type Caller,
} from '../../../servers';
import { toMessageView, withAttachments } from '../message';
import type { MessagingDependencies } from '../ports';

/** Reads the cursor of a history page: the seq of the last message of the previous page. */
function beforeSeqOf(cursor: string | undefined): number | undefined {
  const [text] = decodeCursor(cursor, 1) ?? [];
  if (text === undefined) return undefined;
  const seq = Number(text);
  if (!Number.isSafeInteger(seq))
    throw new ServerRuleError('VALIDATION_FAILED', 'Cursor is not valid');
  return seq;
}

/** Lists a channel's messages, newest first, deleted ones as tombstones (`channel.read`). */
export function listHistory(
  deps: MessagingDependencies,
  caller: Caller,
  channelId: string,
  request: MessageListRequest,
): Promise<MessageListResponse> {
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'channel.read', scope.facts);
    const before = beforeSeqOf(request.cursor);
    const found = await tx.messages.listPage(channelId, { before, limit: request.limit + 1 });
    const rows = await withAttachments(tx.attachments, found);
    return toPage(
      rows,
      request.limit,
      (message) => toMessageView(message, caller.userId),
      (message) => [String(message.seq)],
    );
  });
}
