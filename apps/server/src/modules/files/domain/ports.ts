import type { AuditWrite, ScopeReader } from '../../servers';
import type { ChannelScopeReader } from '../../channels';
import type { ExpiryCandidate, StoredObject, UploadLimits, UploadState } from './upload';

/** A presigned upload: the URL plus the headers the browser must send with it. */
export interface PresignedPut {
  url: string;
  headers: Record<string, string>;
}

/** The object store as the files module sees it; S3 is one adapter (ADR-020 item 3). */
export interface ObjectStore {
  presignPut(
    key: string,
    contentType: string,
    sizeBytes: number,
    ttlSeconds: number,
  ): Promise<PresignedPut>;
  presignGet(
    key: string,
    contentType: string,
    disposition: string,
    ttlSeconds: number,
  ): Promise<string>;
  /** Null when the object does not exist. */
  head(key: string): Promise<StoredObject | null>;
  /** Succeeds when the key is already gone. */
  delete(key: string): Promise<void>;
}

/** One upload row as the use cases see it. */
export interface UploadRecord {
  id: string;
  serverId: string;
  channelId: string;
  uploaderId: string;
  objectKey: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  state: UploadState;
}

export interface NewUpload extends Omit<UploadRecord, 'state'> {
  now: Date;
}

export interface UploadRepo {
  /** How many uploads the user has in state 'requested'. */
  countRequested(userId: string): Promise<number>;
  insert(upload: NewUpload): Promise<void>;
  /** Reads the row and holds it until the transaction ends. */
  findForUpdate(uploadId: string): Promise<UploadRecord | null>;
  findById(uploadId: string): Promise<UploadRecord | null>;
  setState(uploadId: string, state: 'uploaded' | 'expired', now: Date): Promise<void>;
  /** Rows that might need expiry work at `now`: stale 'requested' or 'uploaded', and all 'expired'. */
  findExpiryCandidates(now: Date): Promise<ExpiryCandidate[]>;
  markObjectsDeleted(uploadIds: readonly string[], now: Date): Promise<void>;
  deleteRows(uploadIds: readonly string[]): Promise<void>;
}

/** The repositories and audit writer of one database transaction. */
export interface FilesTransaction {
  servers: ScopeReader;
  channels: ChannelScopeReader;
  uploads: UploadRepo;
  recordAudit(entry: AuditWrite): Promise<void>;
}

export type RunInTransaction = <T>(work: (tx: FilesTransaction) => Promise<T>) => Promise<T>;

export interface FilesDependencies {
  inTransaction: RunInTransaction;
  objectStore: ObjectStore;
  limits: UploadLimits;
  /** Content types a browser may show inline; all others download as attachments. */
  inlineTypes: readonly string[];
  newId: () => string;
  now: () => Date;
}
