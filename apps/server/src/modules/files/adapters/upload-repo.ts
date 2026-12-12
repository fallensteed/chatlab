import { and, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Queryable } from '../../../db/client';
import type { UploadRecord, UploadRepo } from '../domain/ports';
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
  };
}
