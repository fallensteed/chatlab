import type { UploadDownloadResponse } from '@chatlab/contracts';
import { auditOf, ServerRuleError, type Caller } from '../../../servers';
import { contentDisposition } from '../disposition';
import type { FilesDependencies } from '../ports';
import { authorizeOnUpload } from './access';

const GET_TTL_SECONDS = 300;
const MS_PER_SECOND = 1000;

/** Issues a short-lived download link for an attached upload and audits it (`upload.read`). */
export function downloadLink(
  deps: FilesDependencies,
  caller: Caller,
  uploadId: string,
): Promise<UploadDownloadResponse> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const found = await tx.uploads.findById(uploadId);
    const upload = await authorizeOnUpload(tx, caller, 'upload.read', found);
    if (upload.state !== 'attached') {
      throw new ServerRuleError('UPLOAD_NOT_READY', 'The upload is not attached to a message');
    }
    const url = await deps.objectStore.presignGet(
      upload.objectKey,
      upload.contentType,
      contentDisposition(upload.filename, upload.contentType, deps.inlineTypes),
      GET_TTL_SECONDS,
    );
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId: upload.serverId,
        action: 'upload.read',
        targetType: 'upload',
        targetId: upload.id,
        channelId: upload.channelId,
        after: { objectKey: upload.objectKey },
      }),
    );
    return {
      url,
      expiresAt: new Date(now.getTime() + GET_TTL_SECONDS * MS_PER_SECOND).toISOString(),
    };
  });
}
