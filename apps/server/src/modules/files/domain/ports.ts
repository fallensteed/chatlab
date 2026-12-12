import type { StoredObject } from './upload';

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
