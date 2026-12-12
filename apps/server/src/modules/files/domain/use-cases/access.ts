import { loadChannelScope } from '../../../channels';
import { requireAllowed, ServerRuleError, type Caller } from '../../../servers';
import type { FilesTransaction, UploadRecord } from '../ports';

/**
 * Requires the caller may run `actionId` on the upload. A missing upload, or one in a
 * channel the caller cannot see, ends in the same NOT_FOUND as a random id.
 */
export async function authorizeOnUpload(
  tx: FilesTransaction,
  caller: Caller,
  actionId: string,
  found: UploadRecord | null,
): Promise<UploadRecord> {
  if (!found) throw new ServerRuleError('NOT_FOUND', `Not allowed: ${actionId}`);
  const scope = await loadChannelScope(tx, found.channelId, caller.userId);
  requireAllowed(caller, actionId, {
    ...scope.facts,
    guards: { callerIsUploader: found.uploaderId === caller.userId },
  });
  return found;
}
