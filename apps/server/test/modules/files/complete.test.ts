import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { upload } from '../../../src/modules/files';
import { MemoryObjectStore } from '../../../src/modules/files/adapters/memory-object-store';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { createAndPut, filesFixture, PNG, type FilesFixture } from './files-fixture';

describe('POST /api/uploads/:uploadId/complete', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;

  beforeEach(async () => {
    fixture = await filesFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const complete = (token: string, uploadId: string) =>
    fixture.world.call(token, 'POST', `/api/uploads/${uploadId}/complete`);
  const stateOf = async (uploadId: string) =>
    (await database.db.select().from(upload).where(eq(upload.id, uploadId)))[0]?.state;

  it('moves a matching object to uploaded and returns the attachment view', async () => {
    const uploadId = await createAndPut(fixture, fixture.bob, fixture.lobby);

    const reply = await complete(fixture.bob, uploadId);

    expect(reply).toEqual({ status: 200, body: { id: uploadId, ...PNG } });
    expect(await stateOf(uploadId)).toBe('uploaded');
  });

  it('returns the view again when the upload is already uploaded', async () => {
    const uploadId = await createAndPut(fixture, fixture.bob, fixture.lobby);
    await complete(fixture.bob, uploadId);

    const reply = await complete(fixture.bob, uploadId);

    expect(reply.status).toBe(200);
  });

  it('expires the upload and answers UPLOAD_REJECTED when the object is missing', async () => {
    const created = await fixture.world.call(
      fixture.bob,
      'POST',
      `/api/channels/${fixture.lobby}/uploads`,
      PNG,
    );
    const uploadId = (created.body as { uploadId: string }).uploadId;

    const reply = await complete(fixture.bob, uploadId);

    expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_REJECTED' } } });
    expect(await stateOf(uploadId)).toBe('expired');
  });

  it('expires the upload and answers UPLOAD_REJECTED when the stored size is off by one byte', async () => {
    class OffByOneStore extends MemoryObjectStore {
      override async head(key: string) {
        const found = await super.head(key);
        return found && { ...found, sizeBytes: found.sizeBytes + 1 };
      }
    }
    await fixture.world.stop();
    fixture = await filesFixture(database, new OffByOneStore());
    const uploadId = await createAndPut(fixture, fixture.bob, fixture.lobby);

    const reply = await complete(fixture.bob, uploadId);

    expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_REJECTED' } } });
    expect(await stateOf(uploadId)).toBe('expired');
  });

  it('answers UPLOAD_REJECTED for an upload that is already expired', async () => {
    const uploadId = await createAndPut(fixture, fixture.bob, fixture.lobby);
    await database.db.update(upload).set({ state: 'expired' }).where(eq(upload.id, uploadId));

    const reply = await complete(fixture.bob, uploadId);

    expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_REJECTED' } } });
  });

  it('answers FORBIDDEN to another member of the channel', async () => {
    const uploadId = await createAndPut(fixture, fixture.bob, fixture.lobby);

    const reply = await complete(fixture.ada, uploadId);

    expect(reply).toMatchObject({ status: 403, body: { error: { code: 'FORBIDDEN' } } });
    expect(await stateOf(uploadId)).toBe('requested');
  });

  it('answers NOT_FOUND for an unknown id', async () => {
    const reply = await complete(fixture.bob, '00000000-0000-4000-8000-000000000001');

    expect(reply).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
  });
});
