import { describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { channel } from '../../src/modules/channels/adapters/schema';
import { upload } from '../../src/modules/files/adapters/schema';
import { appUser } from '../../src/modules/identity/adapters/schema';
import { message } from '../../src/modules/messaging/adapters/schema';
import { server } from '../../src/modules/servers/adapters/schema';
import { useTestDatabase } from '../support/db';
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  UNIQUE_VIOLATION,
  expectRejected,
} from '../support/postgres';

// The rules of docs/data-model-servers.md#upload-upload-module-files that the database enforces.
const database = useTestDatabase();
const now = new Date('2026-12-12T10:00:00Z');

interface World {
  serverId: string;
  channelId: string;
  userId: string;
  messageId: string;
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
  const [owningServer] = await database.db
    .insert(server)
    .values({
      name: 'Lab',
      visibility: 'public',
      createdBy: user?.id ?? '',
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: server.id });
  const [room] = await database.db
    .insert(channel)
    .values({
      serverId: owningServer?.id ?? '',
      name: 'general',
      position: 0,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: channel.id });
  const [sent] = await database.db
    .insert(message)
    .values({
      serverId: owningServer?.id ?? '',
      channelId: room?.id ?? '',
      authorId: user?.id ?? '',
      seq: 1,
      clientKey: '00000000-0000-4000-8000-000000000001',
      body: 'see attached',
      state: 'live',
      createdAt: now,
    })
    .returning({ id: message.id });
  if (!user || !owningServer || !room || !sent) throw new Error('world setup failed');
  return { serverId: owningServer.id, channelId: room.id, userId: user.id, messageId: sent.id };
}

function uploadRow(world: World, objectKey = 'servers/s/channels/c/one') {
  return {
    serverId: world.serverId,
    channelId: world.channelId,
    uploaderId: world.userId,
    objectKey,
    filename: 'notes.pdf',
    contentType: 'application/pdf',
    sizeBytes: 1024,
    state: 'uploaded',
    createdAt: now,
    updatedAt: now,
  };
}

function attachedRow(world: World, objectKey?: string) {
  return { ...uploadRow(world, objectKey), state: 'attached', messageId: world.messageId };
}

async function countUploads(): Promise<number> {
  const result = await database.db.execute<{ count: string }>(
    sql`SELECT count(*) AS count FROM upload`,
  );
  return Number(result.rows[0]?.count);
}

describe('upload state and message link', () => {
  it('refuses an attached row without a message and an uploaded row with one', async () => {
    const world = await insertWorld();
    await expectRejected(
      database.db.insert(upload).values({ ...uploadRow(world), state: 'attached' }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db.insert(upload).values({ ...uploadRow(world), messageId: world.messageId }),
      CHECK_VIOLATION,
    );
    await expect(database.db.insert(upload).values(attachedRow(world))).resolves.toBeDefined();
  });

  it('refuses a state outside the four lifecycle states', async () => {
    const world = await insertWorld();
    await expectRejected(
      database.db.insert(upload).values({ ...uploadRow(world), state: 'deleted' }),
      CHECK_VIOLATION,
    );
  });
});

describe('upload columns', () => {
  it('refuses a size of zero', async () => {
    const world = await insertWorld();
    await expectRejected(
      database.db.insert(upload).values({ ...uploadRow(world), sizeBytes: 0 }),
      CHECK_VIOLATION,
    );
  });

  it('refuses an empty filename and one of 256 characters, and accepts 255', async () => {
    const world = await insertWorld();
    await expectRejected(
      database.db.insert(upload).values({ ...uploadRow(world), filename: '' }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db.insert(upload).values({ ...uploadRow(world), filename: 'a'.repeat(256) }),
      CHECK_VIOLATION,
    );
    await expect(
      database.db.insert(upload).values({ ...uploadRow(world), filename: 'a'.repeat(255) }),
    ).resolves.toBeDefined();
  });

  it('refuses a second row with the same object key', async () => {
    const world = await insertWorld();
    await database.db.insert(upload).values(uploadRow(world));
    await expectRejected(database.db.insert(upload).values(uploadRow(world)), UNIQUE_VIOLATION);
  });
});

describe('deletion', () => {
  it('removes the channel uploads, attached ones included, when the channel is deleted', async () => {
    const world = await insertWorld();
    await database.db.insert(upload).values(uploadRow(world, 'servers/s/channels/c/one'));
    await database.db.insert(upload).values(attachedRow(world, 'servers/s/channels/c/two'));

    await database.db.delete(channel).where(eq(channel.id, world.channelId));

    expect(await countUploads()).toBe(0);
  });

  it('refuses to delete a message row while an upload points at it', async () => {
    const world = await insertWorld();
    await database.db.insert(upload).values(attachedRow(world));

    await expectRejected(
      database.db.delete(message).where(eq(message.id, world.messageId)),
      FOREIGN_KEY_VIOLATION,
    );
  });
});
