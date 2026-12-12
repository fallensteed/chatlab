import { describe, expect, it } from 'vitest';
import { MemoryObjectStore } from '../../../src/modules/files/adapters/memory-object-store';
import { describeObjectStoreContract } from './object-store-contract';

describeObjectStoreContract('in-memory', () => {
  const store = new MemoryObjectStore();
  return {
    store,
    put: (url, headers, body) => Promise.resolve(store.upload(url, headers, body)),
    get: (url) => Promise.resolve(store.download(url)),
  };
});

describe('in-memory store browser stand-ins', () => {
  it('refuses an upload to a URL it never presigned', () => {
    const store = new MemoryObjectStore();

    expect(store.upload('memory://store/put?key=x', {}, Buffer.from('a'))).toBe(403);
  });

  it('answers 404 for a download of a missing object', async () => {
    const store = new MemoryObjectStore();
    const url = await store.presignGet('missing', 'text/plain', 'attachment');

    expect(store.download(url).status).toBe(404);
  });
});
