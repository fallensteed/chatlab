import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { upload } from '../../src/modules/files';
import { createS3ObjectStore } from '../../src/modules/files/adapters/s3-object-store';
import { closeTestApps } from '../support/app';
import { useTestDatabase } from '../support/db';
import { secret } from '../support/s3';
import { filesFixture, PNG, type FilesFixture } from '../modules/files/files-fixture';

const MAX_BYTES = 26_214_400;

describe('uploads refused before any bytes are stored', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;

  beforeEach(async () => {
    fixture = await filesFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const create = (payload: object) =>
    fixture.world.call(fixture.bob, 'POST', `/api/channels/${fixture.lobby}/uploads`, payload);

  it.each([
    ['oversized', { ...PNG, sizeBytes: MAX_BYTES + 1 }, 413, 'PAYLOAD_TOO_LARGE'],
    ['of a disallowed type', { ...PNG, contentType: 'text/html' }, 415, 'UNSUPPORTED_MEDIA_TYPE'],
  ])('refuses a create that is %s and stores nothing', async (_label, payload, status, code) => {
    const reply = await create(payload);

    expect(reply).toMatchObject({ status, body: { error: { code } } });
    expect(fixture.store.keys()).toEqual([]);
    expect(await database.db.select().from(upload)).toEqual([]);
  });

  it('refuses a PUT of more bytes than declared and leaves no object', async () => {
    const reply = await create(PNG);
    const { putUrl, putHeaders } = reply.body as {
      putUrl: string;
      putHeaders: Record<string, string>;
    };

    const status = fixture.store.upload(putUrl, putHeaders, Buffer.alloc(PNG.sizeBytes + 1));

    expect(status).toBe(403);
    expect(fixture.store.keys()).toEqual([]);
  });

  it('is also refused by the dev S3 store, which leaves no object', async () => {
    const endpoint = 'http://127.0.0.1:19333';
    const store = createS3ObjectStore({
      endpoint,
      publicEndpoint: endpoint,
      region: 'us-east-1',
      bucket: 'chatlab-dev',
      accessKeyId: secret('S3_ACCESS_KEY_ID'),
      secretAccessKey: secret('S3_SECRET_ACCESS_KEY'),
    });
    const key = `servers/test/channels/test/${crypto.randomUUID()}`;
    const put = await store.presignPut(key, PNG.contentType, PNG.sizeBytes, 60);

    const response = await fetch(put.url, {
      method: 'PUT',
      headers: put.headers,
      body: Buffer.alloc(PNG.sizeBytes + 1),
    });

    expect(response.ok).toBe(false);
    expect(await store.head(key)).toBeNull();
  });
});
