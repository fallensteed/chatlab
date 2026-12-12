import { describe, expect, it } from 'vitest';
import { createS3ObjectStore } from '../../../src/modules/files/adapters/s3-object-store';
import { secret } from '../../support/s3';
import { describeObjectStoreContract } from './object-store-contract';

const ENDPOINT = 'http://127.0.0.1:19333'; // ADR-007
const config = {
  endpoint: ENDPOINT,
  publicEndpoint: ENDPOINT,
  region: 'us-east-1',
  bucket: 'chatlab-dev',
  accessKeyId: secret('S3_ACCESS_KEY_ID'),
  secretAccessKey: secret('S3_SECRET_ACCESS_KEY'),
};

describeObjectStoreContract('S3', () => ({
  store: createS3ObjectStore(config),
  put: async (url, headers, body) => (await fetch(url, { method: 'PUT', headers, body })).status,
  get: async (url) => {
    const response = await fetch(url);
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: Buffer.from(await response.arrayBuffer()),
    };
  },
}));

describe('S3 presigned URLs', () => {
  it('signs for the public endpoint and expires after the given time', async () => {
    const store = createS3ObjectStore({ ...config, publicEndpoint: 'https://files.example.test' });

    const put = await store.presignPut('k', 'text/plain', 5, 900);
    const get = new URL(await store.presignGet('k', 'text/plain', 'attachment', 300));

    expect(new URL(put.url).origin).toBe('https://files.example.test');
    expect(new URL(put.url).searchParams.get('X-Amz-Expires')).toBe('900');
    expect(get.searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('rethrows head errors other than not found', async () => {
    const store = createS3ObjectStore({ ...config, secretAccessKey: 'wrong-key' });

    await expect(store.head('k')).rejects.toBeDefined();
  });
});
