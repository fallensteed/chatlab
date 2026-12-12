import type { UploadCreateRequest, UploadCreateResponse } from '@chatlab/contracts';
import { loadChannelScope } from '../../../channels';
import { auditOf, present, requireAllowed, ServerRuleError, type Caller } from '../../../servers';
import type { FilesDependencies, FilesTransaction } from '../ports';
import { checkUploadRequest, objectKeyFor } from '../upload';

const PUT_TTL_SECONDS = 900;
const MS_PER_SECOND = 1000;

interface UploadTarget {
  serverId: string;
  channelId: string;
}

interface CreatedUpload extends UploadTarget {
  uploadId: string;
  objectKey: string;
  now: Date;
}

function auditCreation(
  tx: FilesTransaction,
  caller: Caller,
  created: CreatedUpload,
): Promise<void> {
  return tx.recordAudit(
    auditOf(caller, created.now, {
      serverId: created.serverId,
      action: 'upload.create',
      targetType: 'upload',
      targetId: created.uploadId,
      channelId: created.channelId,
      after: { objectKey: created.objectKey },
    }),
  );
}

/** Presigns the PUT, records the 'requested' row and audits it. */
async function recordRequestedUpload(
  deps: FilesDependencies,
  tx: FilesTransaction,
  caller: Caller,
  target: UploadTarget,
  request: UploadCreateRequest,
): Promise<UploadCreateResponse> {
  const now = deps.now();
  const uploadId = deps.newId();
  const objectKey = objectKeyFor(target.serverId, target.channelId, uploadId);
  const contentType = request.contentType.toLowerCase();
  const signed = await deps.objectStore.presignPut(
    objectKey,
    contentType,
    request.sizeBytes,
    PUT_TTL_SECONDS,
  );
  await tx.uploads.insert({
    id: uploadId,
    ...target,
    uploaderId: caller.userId,
    objectKey,
    filename: request.filename,
    contentType,
    sizeBytes: request.sizeBytes,
    now,
  });
  await auditCreation(tx, caller, { ...target, uploadId, objectKey, now });
  return {
    uploadId,
    putUrl: signed.url,
    putHeaders: signed.headers,
    expiresAt: new Date(now.getTime() + PUT_TTL_SECONDS * MS_PER_SECOND).toISOString(),
  };
}

/** Starts an upload: checks the request, then presigns a PUT for a server-chosen key (`upload.create`). */
export function createUpload(
  deps: FilesDependencies,
  caller: Caller,
  channelId: string,
  request: UploadCreateRequest,
): Promise<UploadCreateResponse> {
  return deps.inTransaction(async (tx) => {
    const scope = await loadChannelScope(tx, channelId, caller.userId);
    requireAllowed(caller, 'upload.create', scope.facts);
    const pending = await tx.uploads.countRequested(caller.userId);
    const checked = checkUploadRequest(request, deps.limits, pending);
    if (!checked.ok) throw new ServerRuleError(checked.code, 'The upload was refused');
    const { serverId } = present(scope.channel);
    return recordRequestedUpload(deps, tx, caller, { serverId, channelId }, request);
  });
}
