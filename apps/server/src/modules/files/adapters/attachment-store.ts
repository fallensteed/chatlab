import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AttachmentView } from '@chatlab/contracts';
import type { Queryable } from '../../../db/client';
import type { AttachmentStore } from '../../messaging';
import { toAttachmentView } from '../domain/upload';
import { upload } from './schema';

type Claim = Parameters<AttachmentStore['attach']>[0];

/** Locks the claimed uploads and attaches them, unless one is not claimable. */
async function attachClaimed(tx: Queryable, claim: Claim): Promise<boolean> {
  const { channelId, uploaderId, uploadIds, messageId, now } = claim;
  const ids = [...new Set(uploadIds)];
  if (ids.length !== uploadIds.length) return false;
  const claimable = await tx
    .select({ id: upload.id })
    .from(upload)
    .where(
      and(
        inArray(upload.id, ids),
        eq(upload.channelId, channelId),
        eq(upload.uploaderId, uploaderId),
        eq(upload.state, 'uploaded'),
      ),
    )
    .for('update');
  if (claimable.length !== ids.length) return false;
  await tx
    .update(upload)
    .set({ state: 'attached', messageId, updatedAt: now })
    .where(inArray(upload.id, ids));
  return true;
}

/** Reads the attached uploads of messages as views, in (created_at, id) order. */
async function readViews(
  tx: Queryable,
  messageIds: readonly string[],
): Promise<Map<string, AttachmentView[]>> {
  const views = new Map<string, AttachmentView[]>();
  if (messageIds.length === 0) return views;
  const rows = await tx
    .select({
      messageId: upload.messageId,
      id: upload.id,
      filename: upload.filename,
      contentType: upload.contentType,
      sizeBytes: upload.sizeBytes,
    })
    .from(upload)
    .where(and(inArray(upload.messageId, [...messageIds]), eq(upload.state, 'attached')))
    .orderBy(asc(upload.createdAt), asc(upload.id));
  for (const { messageId, ...row } of rows) {
    const key = String(messageId); // never null: the CHECK on upload ties message_id to 'attached'
    views.set(key, [...(views.get(key) ?? []), toAttachmentView(row)]);
  }
  return views;
}

/** The uploads of messages over PostgreSQL; `tx` is the transaction of the message use case. */
export function createAttachmentStore(tx: Queryable): AttachmentStore {
  return {
    attach: (claim) => attachClaimed(tx, claim),
    async expireForMessage(messageId, now) {
      await tx
        .update(upload)
        .set({ state: 'expired', messageId: null, updatedAt: now })
        .where(and(eq(upload.messageId, messageId), eq(upload.state, 'attached')));
    },
    viewsForMessages: (messageIds) => readViews(tx, messageIds),
  };
}
