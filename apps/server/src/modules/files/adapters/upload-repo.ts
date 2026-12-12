import { and, count, eq, inArray, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Queryable } from '../../../db/client';
import type { UploadRecord, UploadRepo } from '../domain/ports';
import { REQUESTED_TTL_MS, type ExpiryCandidate } from '../domain/upload';
import { upload } from './schema';

const uploadStateSchema = z.enum(['requested', 'uploaded', 'attached', 'expired']);

const columns = {
  id: upload.id,
  serverId: upload.serverId,
  channelId: upload.channelId,
  uploaderId: upload.uploaderId,
  objectKey: upload.objectKey,
  filename: upload.filename,
  contentType: upload.contentType,
  sizeBytes: upload.sizeBytes,
  state: upload.state,
};

/** The state column is guarded by a CHECK constraint; parsing makes the type honest. */
function toRecord(row: Omit<UploadRecord, 'state'> & { state: string }): UploadRecord {
  return { ...row, state: uploadStateSchema.parse(row.state) };
}

/** Stale unfinished uploads and every expired row, with the object key each one deletes. */
async function findExpiryCandidates(tx: Queryable, now: Date): Promise<ExpiryCandidate[]> {
  const staleBefore = new Date(now.getTime() - REQUESTED_TTL_MS);
  const rows = await tx
    .select({
      id: upload.id,
      state: upload.state,
      updatedAt: upload.updatedAt,
      objectDeletedAt: upload.objectDeletedAt,
      objectKey: upload.objectKey,
    })
    .from(upload)
    .where(
      or(
        eq(upload.state, 'expired'),
        and(inArray(upload.state, ['requested', 'uploaded']), lte(upload.updatedAt, staleBefore)),
      ),
    );
  return rows.map((row) => ({ ...row, state: uploadStateSchema.parse(row.state) }));
}

async function markObjectsDeleted(
  tx: Queryable,
  uploadIds: readonly string[],
  now: Date,
): Promise<void> {
  if (uploadIds.length === 0) return;
  await tx
    .update(upload)
    .set({ objectDeletedAt: now })
    .where(inArray(upload.id, [...uploadIds]));
}

/** Reads and writes upload rows through one open transaction or connection. */
export function createUploadRepo(tx: Queryable): UploadRepo {
  return {
    async countRequested(userId) {
      const [row] = await tx
        .select({ total: count() })
        .from(upload)
        .where(and(eq(upload.uploaderId, userId), eq(upload.state, 'requested')));
      return row?.total ?? 0;
    },
    async insert({ now, ...fields }) {
      await tx.insert(upload).values({
        ...fields,
        state: 'requested',
        createdAt: now,
        updatedAt: now,
      });
    },
    async findForUpdate(uploadId) {
      const [row] = await tx
        .select(columns)
        .from(upload)
        .where(eq(upload.id, uploadId))
        .for('update');
      return row ? toRecord(row) : null;
    },
    async findById(uploadId) {
      const [row] = await tx.select(columns).from(upload).where(eq(upload.id, uploadId));
      return row ? toRecord(row) : null;
    },
    async setState(uploadId, state, now) {
      await tx.update(upload).set({ state, updatedAt: now }).where(eq(upload.id, uploadId));
    },
    findExpiryCandidates: (now) => findExpiryCandidates(tx, now),
    markObjectsDeleted: (uploadIds, now) => markObjectsDeleted(tx, uploadIds, now),
    async deleteRows(uploadIds) {
      if (uploadIds.length > 0) await tx.delete(upload).where(inArray(upload.id, [...uploadIds]));
    },
  };
}
