import type { ObjectStore, RunInTransaction, UploadRepo } from '../ports';
import { expiryActions, type ExpiryCandidate } from '../upload';

const MAX_OBJECT_DELETES_PER_RUN = 500;

export interface ExpireUploadsDependencies {
  inTransaction: RunInTransaction;
  /** Repository outside any transaction: each write commits on its own. */
  uploads: UploadRepo;
  objectStore: ObjectStore;
  now: () => Date;
}

/**
 * Expires stale uploads and drops old expired rows in one transaction, then deletes the
 * objects of expired rows. Deleting only after the commit means a rolled-back row is never
 * left without its object; a failed delete leaves `object_deleted_at` empty, so the next
 * run tries again. Fails after the loop if any delete failed.
 */
export async function expireUploads(deps: ExpireUploadsDependencies): Promise<void> {
  const now = deps.now();
  const toDelete = await deps.inTransaction(async ({ uploads }) => {
    const candidates = await uploads.findExpiryCandidates(now);
    const plan = expiryActions(now, candidates);
    for (const uploadId of plan.expire) await uploads.setState(uploadId, 'expired', now);
    await uploads.deleteRows(plan.deleteRow);
    const wanted = new Set([...plan.deleteObject, ...plan.expire]);
    return candidates.filter((candidate) => wanted.has(candidate.id));
  });
  await deleteObjects(deps, toDelete.slice(0, MAX_OBJECT_DELETES_PER_RUN), now);
}

async function deleteObjects(
  deps: ExpireUploadsDependencies,
  rows: readonly ExpiryCandidate[],
  now: Date,
): Promise<void> {
  const deletedIds: string[] = [];
  const failures: unknown[] = [];
  for (const row of rows) {
    try {
      await deps.objectStore.delete(row.objectKey);
      deletedIds.push(row.id);
    } catch (error) {
      failures.push(error);
    }
  }
  await deps.uploads.markObjectsDeleted(deletedIds, now);
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      String(failures.length) + ' upload objects could not be deleted',
    );
  }
}
