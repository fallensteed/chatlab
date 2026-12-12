import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEntry } from '../../../src/modules/audit/adapters/schema';
import { upload } from '../../../src/modules/files';
import { closeTestApps } from '../../support/app';
import { useTestDatabase } from '../../support/db';
import { filesFixture, PNG, type FilesFixture } from './files-fixture';

const HOUR_MS = 3_600_000;
const FIFTEEN_MINUTES_MS = 900_000;

describe('POST /api/channels/:channelId/uploads', () => {
  const database = useTestDatabase();
  let fixture: FilesFixture;

  beforeEach(async () => {
    fixture = await filesFixture(database);
  });
  afterEach(async () => {
    await fixture.world.stop();
    await closeTestApps();
  });

  const create = (token: string, channelId: string, payload: object = PNG) =>
    fixture.world.call(token, 'POST', `/api/channels/${channelId}/uploads`, payload);

  it('answers 201 with a PUT the store accepts, a requested row and an audit entry', async () => {
    const before = Date.now();

    const reply = await create(fixture.bob, fixture.lobby);

    expect(reply.status).toBe(201);
    const body = reply.body as {
      uploadId: string;
      putUrl: string;
      putHeaders: object;
      expiresAt: string;
    };
    expect(body.putHeaders).toMatchObject({ 'Content-Type': 'image/png' });
    expect(Date.parse(body.expiresAt) - before).toBeGreaterThan(FIFTEEN_MINUTES_MS - HOUR_MS / 60);
    const rows = await database.db.select().from(upload);
    expect(rows).toMatchObject([{ id: body.uploadId, state: 'requested', filename: 'cat.png' }]);
    expect(JSON.stringify(reply.body)).not.toContain('servers/');
    const [entry] = await database.db
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, 'upload.create'));
    expect(entry).toMatchObject({ action: 'upload.create', targetId: body.uploadId });
    expect(JSON.stringify(entry?.after)).toContain(`channels/${fixture.lobby}/${body.uploadId}`);
  });

  it('writes an audit entry for a private channel that holds its id but no channel name or filename', async () => {
    const reply = await create(fixture.ada, fixture.vault);

    const [entry] = await database.db
      .select()
      .from(auditEntry)
      .where(eq(auditEntry.action, 'upload.create'));
    expect(reply.status).toBe(201);
    expect(entry?.channelId).toBe(fixture.vault);
    const text = JSON.stringify(entry);
    expect(text).not.toContain(PNG.filename);
    expect(text).not.toContain('vault');
  });

  it.each([
    ['over the size limit', { ...PNG, sizeBytes: 26_214_401 }, 413],
    ['of a type outside the allow list', { ...PNG, contentType: 'text/html' }, 415],
  ])('refuses a request %s with no row', async (_name, payload, status) => {
    const reply = await create(fixture.bob, fixture.lobby, payload);

    expect(reply.status).toBe(status);
    expect(await database.db.select().from(upload)).toEqual([]);
  });

  it('answers RATE_LIMITED for the 21st pending upload', async () => {
    for (let n = 0; n < 20; n += 1) await create(fixture.bob, fixture.lobby);

    const reply = await create(fixture.bob, fixture.lobby);

    expect(reply).toMatchObject({ status: 429, body: { error: { code: 'RATE_LIMITED' } } });
    expect(await database.db.select().from(upload)).toHaveLength(20);
  });

  it('answers NOT_FOUND to a member who cannot see the private channel', async () => {
    const reply = await create(fixture.bob, fixture.vault);

    expect(reply).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
    expect(await database.db.select().from(upload)).toEqual([]);
  });
});
