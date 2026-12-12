import type { UploadCompleteResponse } from '@chatlab/contracts';
import { ServerRuleError, type Caller } from '../../../servers';
import type { FilesDependencies, UploadRecord } from '../ports';
import { toAttachmentView, verifyStoredObject } from '../upload';
import { authorizeOnUpload } from './access';

type Outcome = { isAccepted: true; upload: UploadRecord } | { isAccepted: false };

/**
 * Checks the stored object against what was declared (`upload.complete`). A mismatch
 * expires the upload and is committed before the refusal is raised.
 */
export async function completeUpload(
  deps: FilesDependencies,
  caller: Caller,
  uploadId: string,
): Promise<UploadCompleteResponse> {
  const now = deps.now();
  const outcome = await deps.inTransaction(async (tx): Promise<Outcome> => {
    const found = await tx.uploads.findForUpdate(uploadId);
    const upload = await authorizeOnUpload(tx, caller, 'upload.complete', found);
    if (upload.state === 'uploaded') return { isAccepted: true, upload };
    if (upload.state !== 'requested') return { isAccepted: false };
    const head = await deps.objectStore.head(upload.objectKey);
    const verdict = verifyStoredObject(upload, head);
    await tx.uploads.setState(upload.id, verdict === 'uploaded' ? 'uploaded' : 'expired', now);
    return verdict === 'uploaded' ? { isAccepted: true, upload } : { isAccepted: false };
  });
  if (!outcome.isAccepted) {
    throw new ServerRuleError('UPLOAD_REJECTED', 'The uploaded object does not match the request');
  }
  return toAttachmentView(outcome.upload);
}
