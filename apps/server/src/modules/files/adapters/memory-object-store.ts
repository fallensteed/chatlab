import type { ObjectStore, PresignedPut } from '../domain/ports';
import type { StoredObject } from '../domain/upload';

const MEMORY_ORIGIN = 'memory://store/';

interface MemoryObject {
  body: Buffer;
  contentType: string;
}

/** What a download answers with: status, the response headers the store would set, and the body. */
export interface MemoryDownload {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/**
 * An ObjectStore for use-case tests. `upload` and `download` stand in for the browser's
 * requests; size and type are checked like the real store, signatures and expiry are not.
 */
export class MemoryObjectStore implements ObjectStore {
  private readonly objects = new Map<string, MemoryObject>();
  private readonly pendingPuts = new Map<string, StoredObject & { key: string }>();

  presignPut(key: string, contentType: string, sizeBytes: number): Promise<PresignedPut> {
    const url = `${MEMORY_ORIGIN}put?key=${encodeURIComponent(key)}`;
    this.pendingPuts.set(url, { key, contentType, sizeBytes });
    return Promise.resolve({ url, headers: { 'Content-Type': contentType } });
  }

  presignGet(key: string, contentType: string, disposition: string): Promise<string> {
    const query = new URLSearchParams({ key, type: contentType, disposition });
    return Promise.resolve(`${MEMORY_ORIGIN}get?${query.toString()}`);
  }

  head(key: string): Promise<StoredObject | null> {
    const found = this.objects.get(key);
    const result = found && { sizeBytes: found.body.length, contentType: found.contentType };
    return Promise.resolve(result ?? null);
  }

  delete(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }

  /** The keys of the stored objects, for tests that check nothing was stored. */
  keys(): string[] {
    return [...this.objects.keys()];
  }

  /** Answers the status the store would give a browser's PUT to a presigned URL. */
  upload(url: string, headers: Record<string, string>, body: Buffer): number {
    const expected = this.pendingPuts.get(url);
    const isAccepted =
      expected !== undefined &&
      body.length === expected.sizeBytes &&
      headers['Content-Type'] === expected.contentType;
    if (!isAccepted) return 403;
    this.objects.set(expected.key, { body, contentType: expected.contentType });
    return 200;
  }

  /** Answers what the store would give a browser's GET of a presigned URL. */
  download(url: string): MemoryDownload {
    const query = new URL(url).searchParams;
    const found = this.objects.get(String(query.get('key')));
    if (!found) return { status: 404, headers: {}, body: Buffer.alloc(0) };
    return {
      status: 200,
      headers: {
        'content-type': String(query.get('type')),
        'content-disposition': String(query.get('disposition')),
      },
      body: found.body,
    };
  }
}
