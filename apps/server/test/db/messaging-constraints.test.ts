import { describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { channel } from '../../src/modules/channels/adapters/schema';
import { appUser } from '../../src/modules/identity/adapters/schema';
import { channelEvent, message, readState } from '../../src/modules/messaging/adapters/schema';
import { server } from '../../src/modules/servers/adapters/schema';
import { useTestDatabase } from '../support/db';
import { CHECK_VIOLATION, UNIQUE_VIOLATION, expectRejected } from '../support/postgres';

// The rules of docs/data-model-servers.md that the database itself enforces for messaging.
const database = useTestDatabase();
const now = new Date('2026-12-12T10:00:00Z');
const KEY_ONE = '00000000-0000-4000-8000-000000000001';
const KEY_TWO = '00000000-0000-4000-8000-000000000002';

interface World {
  serverId: string;
  channelId: string;
  userId: string;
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
  if (!user || !owningServer || !room) throw new Error('world setup failed');
  return { serverId: owningServer.id, channelId: room.id, userId: user.id };
}

function liveMessage(world: World, seq: number, clientKey = KEY_ONE) {
  return {
    serverId: world.serverId,
    channelId: world.channelId,
    authorId: world.userId,
    seq,
    clientKey,
    body: 'hello',
    state: 'live',
    createdAt: now,
  };
}

async function insertMessage(world: World, seq: number, clientKey = KEY_ONE): Promise<string> {
  const [row] = await database.db
    .insert(message)
    .values(liveMessage(world, seq, clientKey))
    .returning({ id: message.id });
  if (!row) throw new Error('insert returned no row');
  return row.id;
}

function eventRow(world: World, messageId: string, seq: number) {
  return {
    serverId: world.serverId,
    channelId: world.channelId,
    seq,
    type: 'messageCreated',
    messageId,
    actorId: world.userId,
    at: now,
  };
}

async function countRows(table: 'message' | 'channel_event' | 'read_state'): Promise<number> {
  const result = await database.db.execute<{ count: string }>(
    sql`SELECT count(*) AS count FROM ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.count);
}

describe('message', () => {
  it('refuses a deleted row that keeps its body and a live row with an empty one', async () => {
    const world = await insertWorld();
    const deleted = { ...liveMessage(world, 1), state: 'deleted', deletedAt: now };
    await expectRejected(database.db.insert(message).values(deleted), CHECK_VIOLATION);
    await expectRejected(
      database.db.insert(message).values({ ...liveMessage(world, 1), body: '' }),
      CHECK_VIOLATION,
    );
  });

  it('accepts a tombstone with no body and a deletion time, and refuses a deleted row without one', async () => {
    const world = await insertWorld();
    const tombstone = { ...liveMessage(world, 1), state: 'deleted', body: null };
    await expectRejected(database.db.insert(message).values(tombstone), CHECK_VIOLATION);
    await expect(
      database.db.insert(message).values({ ...tombstone, deletedAt: now }),
    ).resolves.toBeDefined();
  });

  it('refuses an empty body and a body over 4000 characters', async () => {
    const world = await insertWorld();
    await expectRejected(
      database.db.insert(message).values({ ...liveMessage(world, 1), body: '' }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db.insert(message).values({ ...liveMessage(world, 1), body: 'x'.repeat(4001) }),
      CHECK_VIOLATION,
    );
    await expect(
      database.db.insert(message).values({ ...liveMessage(world, 1), body: 'x'.repeat(4000) }),
    ).resolves.toBeDefined();
  });

  it('refuses a repeated client key from the same author in a channel', async () => {
    const world = await insertWorld();
    await insertMessage(world, 1);
    await expectRejected(
      database.db.insert(message).values(liveMessage(world, 2)),
      UNIQUE_VIOLATION,
    );
  });

  it('refuses a second message with the same seq in a channel', async () => {
    const world = await insertWorld();
    await insertMessage(world, 1);
    await expectRejected(
      database.db.insert(message).values(liveMessage(world, 1, KEY_TWO)),
      UNIQUE_VIOLATION,
    );
  });
});

describe('channel_event', () => {
  it('refuses a second event with the same seq in a channel and an unknown type', async () => {
    const world = await insertWorld();
    const messageId = await insertMessage(world, 1);
    await database.db.insert(channelEvent).values(eventRow(world, messageId, 1));
    await expectRejected(
      database.db.insert(channelEvent).values(eventRow(world, messageId, 1)),
      UNIQUE_VIOLATION,
    );
    await expectRejected(
      database.db
        .insert(channelEvent)
        .values({ ...eventRow(world, messageId, 2), type: 'messageMoved' }),
      CHECK_VIOLATION,
    );
  });
});

describe('read_state', () => {
  it('refuses a negative last_read_seq and accepts zero', async () => {
    const world = await insertWorld();
    const row = {
      serverId: world.serverId,
      channelId: world.channelId,
      userId: world.userId,
      lastReadSeq: 0,
      updatedAt: now,
    };
    await expectRejected(
      database.db.insert(readState).values({ ...row, lastReadSeq: -1 }),
      CHECK_VIOLATION,
    );
    await expect(database.db.insert(readState).values(row)).resolves.toBeDefined();
  });
});

describe('channel deletion', () => {
  it('removes the channel messages, events and read states', async () => {
    const world = await insertWorld();
    const messageId = await insertMessage(world, 1);
    await database.db.insert(channelEvent).values(eventRow(world, messageId, 1));
    await database.db.insert(readState).values({
      serverId: world.serverId,
      channelId: world.channelId,
      userId: world.userId,
      lastReadSeq: 1,
      updatedAt: now,
    });

    await database.db.delete(channel).where(eq(channel.id, world.channelId));

    expect(await countRows('message')).toBe(0);
    expect(await countRows('channel_event')).toBe(0);
    expect(await countRows('read_state')).toBe(0);
  });
});
