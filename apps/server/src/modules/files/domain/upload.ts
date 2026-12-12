import type { AttachmentView, UploadCreateRequest } from '@chatlab/contracts';

const MS_PER_HOUR = 3_600_000;
/** The shortest time any upload state waits before the expiry job may touch it. */
export const REQUESTED_TTL_MS = MS_PER_HOUR;
const UPLOADED_TTL_MS = 24 * MS_PER_HOUR;
const DELETED_ROW_TTL_MS = 7 * 24 * MS_PER_HOUR;

/** The configurable limits of one upload request (ADR-020 item 5). */
export interface UploadLimits {
  maxBytes: number;
  allowedTypes: readonly string[];
  /** Most uploads a user may have in state 'requested'. */
  maxPending: number;
}

export type UploadRequestCheck =
  | { ok: true }
  | { ok: false; code: 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA_TYPE' | 'RATE_LIMITED' };

/** Decides whether an upload may be presigned, before any object store call. */
export function checkUploadRequest(
  request: UploadCreateRequest,
  limits: UploadLimits,
  pendingCount: number,
): UploadRequestCheck {
  if (request.sizeBytes > limits.maxBytes) return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
  // A type with parameters never equals an allow-list entry, so it is refused too.
  if (!limits.allowedTypes.includes(request.contentType.toLowerCase())) {
    return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' };
  }
  if (pendingCount >= limits.maxPending) return { ok: false, code: 'RATE_LIMITED' };
  return { ok: true };
}

/** The server-chosen object key; the filename never appears in it. */
export function objectKeyFor(serverId: string, channelId: string, uploadId: string): string {
  return `servers/${serverId}/channels/${channelId}/${uploadId}`;
}

/** What the object store reports for a key. */
export interface StoredObject {
  sizeBytes: number;
  contentType: string;
}

/** Compares the stored object with what the upload declared. */
export function verifyStoredObject(
  upload: StoredObject,
  head: StoredObject | null,
): 'uploaded' | 'rejected' {
  if (head === null) return 'rejected';
  const isSameSize = head.sizeBytes === upload.sizeBytes;
  const isSameType = head.contentType.toLowerCase() === upload.contentType.toLowerCase();
  return isSameSize && isSameType ? 'uploaded' : 'rejected';
}

export type UploadState = 'requested' | 'uploaded' | 'attached' | 'expired';

/** The part of an upload that people see; it never carries the object key. */
export function toAttachmentView(upload: {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}): AttachmentView {
  const { id, filename, contentType, sizeBytes } = upload;
  return { id, filename, contentType, sizeBytes };
}

/** The columns the expiry job reads. */
export interface UploadRow {
  id: string;
  state: UploadState;
  updatedAt: Date;
  objectDeletedAt: Date | null;
}

/** An expiry job row plus where its object lives. */
export interface ExpiryCandidate extends UploadRow {
  objectKey: string;
}

export interface ExpiryPlan {
  /** Ids to move to 'expired'. */
  expire: string[];
  /** Ids of expired rows whose object still exists. */
  deleteObject: string[];
  /** Ids of rows whose object has been gone long enough to drop the row. */
  deleteRow: string[];
}

/** Picks what the expiry job must do for each row at `now`. */
export function expiryActions(now: Date, rows: readonly UploadRow[]): ExpiryPlan {
  const plan: ExpiryPlan = { expire: [], deleteObject: [], deleteRow: [] };
  const isOlderThan = (date: Date, ttlMs: number): boolean =>
    now.getTime() - date.getTime() >= ttlMs;
  for (const row of rows) {
    if (row.state === 'requested' && isOlderThan(row.updatedAt, REQUESTED_TTL_MS)) {
      plan.expire.push(row.id);
    } else if (row.state === 'uploaded' && isOlderThan(row.updatedAt, UPLOADED_TTL_MS)) {
      plan.expire.push(row.id);
    } else if (row.state === 'expired' && row.objectDeletedAt === null) {
      plan.deleteObject.push(row.id);
    } else if (
      row.state === 'expired' &&
      row.objectDeletedAt !== null &&
      isOlderThan(row.objectDeletedAt, DELETED_ROW_TTL_MS)
    ) {
      plan.deleteRow.push(row.id);
    }
  }
  return plan;
}
