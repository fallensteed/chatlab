import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { attach, createAndPut, filesFixture, idOf, type FilesFixture } from './files-fixture';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000001';

describe('GET /api/uploads/:uploadId/download', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;

  beforeEach(async () => {
    fixture = await filesFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const download = (token: string, uploadId: string) =>
    fixture.world.call(token, 'GET', `/api/uploads/${uploadId}/download`);

  async function attachedUpload(channelId: string): Promise<string> {
    const uploadId = await createAndPut(fixture, fixture.ada, channelId);
    await fixture.world.call(fixture.ada, 'POST', `/api/uploads/${uploadId}/complete`);
    const sent = await fixture.world.call(
      fixture.ada,
      'POST',
      `/api/channels/${channelId}/messages`,
      {
        clientKey: '00000000-0000-4000-8000-000000000009',
        body: 'here',
      },
    );
    await attach(database, uploadId, idOf(sent.body));
    return uploadId;
  }

  it('answers a link that serves the stored object and audits the issue without a key in the reply', async () => {
    const uploadId = await attachedUpload(fixture.lobby);

    const reply = await download(fixture.bob, uploadId);

    expect(reply.status).toBe(200);
    const { url } = reply.body as { url: string };
    expect(fixture.store.download(url)).toMatchObject({
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
    expect(JSON.stringify(reply.body)).not.toContain('servers/');
    const entries = await database.db
      .select()
      .from(auditEntry)
      .where(and(eq(auditEntry.action, 'upload.read'), eq(auditEntry.targetId, uploadId)));
    expect(entries).toHaveLength(1);
  });

  it('answers UPLOAD_NOT_READY for an upload that is uploaded but not attached', async () => {
    const uploadId = await createAndPut(fixture, fixture.bob, fixture.lobby);
    await fixture.world.call(fixture.bob, 'POST', `/api/uploads/${uploadId}/complete`);

    const reply = await download(fixture.bob, uploadId);

    expect(reply).toMatchObject({ status: 409, body: { error: { code: 'UPLOAD_NOT_READY' } } });
  });

  it('answers a hidden private channel exactly like a random id', async () => {
    const uploadId = await attachedUpload(fixture.vault);

    const hidden = await download(fixture.bob, uploadId);
    const random = await download(fixture.bob, UNKNOWN_ID);

    expect(hidden).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
    expect(hidden.body).toMatchObject({
      error: { message: (random.body as { error: { message: string } }).error.message },
    });
  });
});
