import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ObjectStore } from '../../../src/modules/files/domain/ports';

const TTL_SECONDS = 300;
const TYPE = 'text/plain';

/** How a test sends the browser's requests to one store implementation. */
export interface StoreHarness {
  store: ObjectStore;
  put: (url: string, headers: Record<string, string>, body: Buffer) => Promise<number>;
  get: (url: string) => Promise<{ status: number; headers: Record<string, string>; body: Buffer }>;
}

const newKey = (): string => `test/${randomUUID()}`;

function case0(createHarness: () => StoreHarness): void {
  it('stores a presigned PUT with the declared size', async () => {
    const { store, put } = createHarness();
    const key = newKey();
    const body = Buffer.from('hello');

    const target = await store.presignPut(key, TYPE, body.length, TTL_SECONDS);
    const status = await put(target.url, target.headers, body);

    expect(status).toBe(200);
    expect(await store.head(key)).toEqual({ sizeBytes: 5, contentType: TYPE });
  });
}

function case1(createHarness: () => StoreHarness): void {
  it('refuses a body one byte larger and stores nothing', async () => {
    const { store, put } = createHarness();
    const key = newKey();

    const target = await store.presignPut(key, TYPE, 5, TTL_SECONDS);
    const status = await put(target.url, target.headers, Buffer.from('hello!'));

    expect(status).toBeGreaterThanOrEqual(400);
    expect(await store.head(key)).toBeNull();
  });
}

function case2(createHarness: () => StoreHarness): void {
  it('refuses a PUT with another Content-Type', async () => {
    const { store, put } = createHarness();
    const key = newKey();

    const target = await store.presignPut(key, TYPE, 5, TTL_SECONDS);
    const status = await put(target.url, { 'Content-Type': 'image/png' }, Buffer.from('hello'));

    expect(status).toBeGreaterThanOrEqual(400);
    expect(await store.head(key)).toBeNull();
  });
}

function case3(createHarness: () => StoreHarness): void {
  it('serves a presigned GET with the given type and disposition', async () => {
    const { store, put, get } = createHarness();
    const key = newKey();
    const target = await store.presignPut(key, TYPE, 5, TTL_SECONDS);
    await put(target.url, target.headers, Buffer.from('hello'));

    const url = await store.presignGet(key, TYPE, 'attachment', TTL_SECONDS);
    const response = await get(url);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe(TYPE);
    expect(response.headers['content-disposition']).toBe('attachment');
    expect(response.body.toString()).toBe('hello');
  });
}

function case4(createHarness: () => StoreHarness): void {
  it('answers null for the head of a missing key', async () => {
    const { store } = createHarness();

    expect(await store.head(newKey())).toBeNull();
  });
}

function case5(createHarness: () => StoreHarness): void {
  it('deletes an object and accepts deleting a missing key', async () => {
    const { store, put } = createHarness();
    const key = newKey();
    const target = await store.presignPut(key, TYPE, 5, TTL_SECONDS);
    await put(target.url, target.headers, Buffer.from('hello'));

    await store.delete(key);
    await expect(store.delete(key)).resolves.toBeUndefined();

    expect(await store.head(key)).toBeNull();
  });
}

/** The behaviour every ObjectStore must show, real or fake. */
export function describeObjectStoreContract(name: string, createHarness: () => StoreHarness): void {
  describe(`${name} object store contract`, () => {
    case0(createHarness);
    case1(createHarness);
    case2(createHarness);
    case3(createHarness);
    case4(createHarness);
    case5(createHarness);
  });
}
