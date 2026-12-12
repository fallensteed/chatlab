import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { appSetting } from '../../src/modules/admin/adapters/schema';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { channel } from '../../src/modules/channels/adapters/schema';
import { upload } from '../../src/modules/files/adapters/schema';
import { appUser } from '../../src/modules/identity/adapters/schema';
import { message } from '../../src/modules/messaging/adapters/schema';
import { server } from '../../src/modules/servers/adapters/schema';
import { databaseUrl, useTestDatabase, workerAppUrl, workerDatabaseName } from '../support/db';
import { CHECK_VIOLATION, expectRejected } from '../support/postgres';

// docs/data-model.md#database-roles and the Phase 6 migration (ADR-021 items 1 and 2).
const database = useTestDatabase();
const now = new Date('2026-12-12T10:00:00Z');
const PERMISSION_DENIED = '42501';
const backfillFile = new URL(
  '../../drizzle/0005_admin_settings_and_audit_channel.sql',
  import.meta.url,
);

interface World {
  userId: string;
  serverId: string;
  channelId: string;
  messageId: string;
  uploadId: string;
}

async function insertWorld(): Promise<World> {
  const [user] = await database.db
    .insert(appUser)
    .values({
      issuer: 'https://issuer.test',
      subject: 'ada',
      displayName: 'ada',
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: appUser.id });
  const userId = user?.id ?? '';
  const [lab] = await database.db
    .insert(server)
    .values({
      name: 'Lab',
      visibility: 'public',
      createdBy: userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: server.id });
  const serverId = lab?.id ?? '';
  const [room] = await database.db
    .insert(channel)
    .values({ serverId, name: 'general', position: 0, createdAt: now, updatedAt: now })
    .returning({ id: channel.id });
  const channelId = room?.id ?? '';
  const [sent] = await database.db
    .insert(message)
    .values({
      serverId,
      channelId,
      authorId: userId,
      seq: 1,
      clientKey: '00000000-0000-4000-8000-000000000001',
      body: 'hello',
      state: 'live',
      createdAt: now,
    })
    .returning({ id: message.id });
  const [file] = await database.db
    .insert(upload)
    .values({
      serverId,
      channelId,
      uploaderId: userId,
      objectKey: 'servers/s/channels/c/one',
      filename: 'notes.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      state: 'uploaded',
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: upload.id });
  return { userId, serverId, channelId, messageId: sent?.id ?? '', uploadId: file?.id ?? '' };
}

async function insertEntry(world: World, targetType: string, targetId: string | null) {
  const [entry] = await database.db
    .insert(auditEntry)
    .values({
      at: now,
      actorId: world.userId,
      serverId: world.serverId,
      action: `${targetType}.test`,
      targetType,
      targetId,
      requestId: 'req-1',
    })
    .returning({ id: auditEntry.id });
  return entry?.id ?? '';
}

/** Raw driver errors carry the PostgreSQL code on the error itself. */
async function codeOf(work: Promise<unknown>): Promise<string | undefined> {
  return work.then(
    () => undefined,
    (error: unknown) => (error as { code?: string }).code,
  );
}

describe('the chatlab_app role', () => {
  let app: pg.Client;
  let owner: pg.Client;
  beforeAll(async () => {
    app = new pg.Client({ connectionString: workerAppUrl() });
    owner = new pg.Client({
      connectionString: databaseUrl(
        database.adminUrl,
        workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1'),
      ),
    });
    await Promise.all([app.connect(), owner.connect()]);
  });
  afterAll(async () => {
    await Promise.all([app.end(), owner.end()]);
  });

  it('may insert and read audit entries but not update, delete or truncate them', async () => {
    const world = await insertWorld();
    const entryId = await insertEntry(world, 'server', world.serverId);

    const read = await app.query('SELECT id FROM audit_entry WHERE id = $1', [entryId]);
    expect(read.rowCount).toBe(1);
    expect(await codeOf(app.query("UPDATE audit_entry SET action = 'x'"))).toBe(PERMISSION_DENIED);
    expect(await codeOf(app.query('DELETE FROM audit_entry'))).toBe(PERMISSION_DENIED);
    expect(await codeOf(app.query('TRUNCATE audit_entry'))).toBe(PERMISSION_DENIED);
  });

  it('still nulls audit_entry.server_id when it deletes a server (the FK action runs as owner)', async () => {
    const world = await insertWorld();
    const entryId = await insertEntry(world, 'server', world.serverId);
    await app.query('DELETE FROM upload; DELETE FROM message; DELETE FROM channel');
    await app.query('DELETE FROM server WHERE id = $1', [world.serverId]);

    const [entry] = await database.db
      .select({ serverId: auditEntry.serverId })
      .from(auditEntry)
      .where(eq(auditEntry.id, entryId));
    expect(entry?.serverId).toBeNull();
  });

  it('backfill sets channel_id for channel, message and upload entries and leaves others NULL', async () => {
    const world = await insertWorld();
    const ids = {
      channel: await insertEntry(world, 'channel', world.channelId),
      message: await insertEntry(world, 'message', world.messageId),
      upload: await insertEntry(world, 'upload', world.uploadId),
      server: await insertEntry(world, 'server', world.serverId),
      goneUpload: await insertEntry(world, 'upload', '00000000-0000-7000-8000-000000000009'),
    };
    const updates = readFileSync(backfillFile, 'utf8')
      .split('--> statement-breakpoint')
      .map((statement) => statement.replace(/^--.*$/gm, '').trim())
      .filter((statement) => statement.startsWith('UPDATE'));
    expect(updates).toHaveLength(3);
    for (const statement of updates) await owner.query(statement);

    const rows = await database.db
      .select({ id: auditEntry.id, channelId: auditEntry.channelId })
      .from(auditEntry);
    const channelOf = (id: string) => rows.find((row) => row.id === id)?.channelId;
    expect(channelOf(ids.channel)).toBe(world.channelId);
    expect(channelOf(ids.message)).toBe(world.channelId);
    expect(channelOf(ids.upload)).toBe(world.channelId);
    expect(channelOf(ids.server)).toBeNull();
    expect(channelOf(ids.goneUpload)).toBeNull();
  });
});

describe('app_setting', () => {
  it('stores server_creation and refuses an unknown key', async () => {
    await database.db
      .insert(appSetting)
      .values({ key: 'server_creation', value: 'app_admins', updatedAt: now });
    await expectRejected(
      database.db.insert(appSetting).values({ key: 'theme', value: 'dark', updatedAt: now }),
      CHECK_VIOLATION,
    );
  });
});
