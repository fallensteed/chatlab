import { describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { channel, channelMember } from '../../src/modules/channels/adapters/schema';
import { appUser } from '../../src/modules/identity/adapters/schema';
import { invite, membership, server } from '../../src/modules/servers/adapters/schema';
import { useTestDatabase } from '../support/db';
import { CHECK_VIOLATION, UNIQUE_VIOLATION, expectRejected } from '../support/postgres';

// The rules of docs/data-model-servers.md that the database itself enforces.
const database = useTestDatabase();
const now = new Date('2026-12-12T10:00:00Z');
const inTwoDays = new Date('2026-12-14T10:00:00Z');

async function insertUser(subject: string): Promise<string> {
  const [row] = await database.db
    .insert(appUser)
    .values({
      issuer: 'https://issuer.test',
      subject,
      displayName: subject,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: appUser.id });
  if (!row) throw new Error('insert returned no row');
  return row.id;
}

async function insertServer(createdBy: string): Promise<string> {
  const [row] = await database.db
    .insert(server)
    .values({ name: 'Lab', visibility: 'public', createdBy, createdAt: now, updatedAt: now })
    .returning({ id: server.id });
  if (!row) throw new Error('insert returned no row');
  return row.id;
}

function membershipRow(serverId: string, userId: string) {
  return { serverId, userId, state: 'active', joinedAt: now, updatedAt: now };
}

function inviteRow(serverId: string, createdBy: string, codeByte = 1) {
  return {
    serverId,
    createdBy,
    codeHash: Buffer.alloc(32, codeByte),
    codeHint: 'abcd',
    state: 'active',
    maxUses: 2,
    expiresAt: inTwoDays,
    createdAt: now,
  };
}

function channelRow(serverId: string, name: string, position = 0) {
  return { serverId, name, position, createdAt: now, updatedAt: now };
}

async function insertChannel(serverId: string, name: string): Promise<string> {
  const [row] = await database.db
    .insert(channel)
    .values(channelRow(serverId, name))
    .returning({ id: channel.id });
  if (!row) throw new Error('insert returned no row');
  return row.id;
}

async function countRows(table: 'membership' | 'invite' | 'channel' | 'channel_member') {
  const result = await database.db.execute<{ count: string }>(
    sql`SELECT count(*) AS count FROM ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.count);
}

describe('membership', () => {
  it('defaults the role to member and refuses a second row for the same server and user', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    const [row] = await database.db
      .insert(membership)
      .values(membershipRow(serverId, userId))
      .returning();
    expect(row?.role).toBe('member');
    await expectRejected(
      database.db.insert(membership).values(membershipRow(serverId, userId)),
      UNIQUE_VIOLATION,
    );
  });

  it('refuses a ban reason on a membership that is not banned, and accepts it on a ban', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    await expectRejected(
      database.db
        .insert(membership)
        .values({ ...membershipRow(serverId, userId), banReason: 'spam' }),
      CHECK_VIOLATION,
    );
    const banned = { ...membershipRow(serverId, userId), state: 'banned', banReason: 'spam' };
    await expect(database.db.insert(membership).values(banned)).resolves.toBeDefined();
  });
});

describe('invite', () => {
  it('refuses uses above max_uses', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    const [row] = await database.db.insert(invite).values(inviteRow(serverId, userId)).returning();
    expect(row?.uses).toBe(0);
    await expectRejected(
      database.db.update(invite).set({ uses: 3 }).where(eq(invite.serverId, serverId)),
      CHECK_VIOLATION,
    );
  });

  it('refuses an expiry more than 30 days after creation and an active invite with ended_at', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    const tooLate = new Date('2027-01-12T10:00:01Z');
    await expectRejected(
      database.db.insert(invite).values({ ...inviteRow(serverId, userId), expiresAt: tooLate }),
      CHECK_VIOLATION,
    );
    await expectRejected(
      database.db.insert(invite).values({ ...inviteRow(serverId, userId), endedAt: now }),
      CHECK_VIOLATION,
    );
  });
});

describe('channel', () => {
  it('refuses a second live channel whose name differs only in case', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    await insertChannel(serverId, 'General');
    await expectRejected(
      database.db.insert(channel).values(channelRow(serverId, 'general', 1)),
      UNIQUE_VIOLATION,
    );
  });

  it('allows the name again once the first channel is soft-deleted', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    const firstId = await insertChannel(serverId, 'General');
    await database.db.update(channel).set({ deletedAt: now }).where(eq(channel.id, firstId));
    const [row] = await database.db
      .insert(channel)
      .values(channelRow(serverId, 'general', 1))
      .returning();
    expect(row).toMatchObject({ topic: '', visibility: 'public', lastSeq: 0 });
  });
});

describe('deleting a server row', () => {
  it('cascades to membership, invite, channel and channel_member and clears audit server ids', async () => {
    const userId = await insertUser('ada');
    const serverId = await insertServer(userId);
    await database.db.insert(membership).values(membershipRow(serverId, userId));
    await database.db.insert(invite).values(inviteRow(serverId, userId));
    const channelId = await insertChannel(serverId, 'secret');
    await database.db
      .insert(channelMember)
      .values({ serverId, channelId, userId, addedBy: userId, addedAt: now });
    await database.db.insert(auditEntry).values({
      at: now,
      actorId: userId,
      serverId,
      action: 'server.create',
      targetType: 'server',
      targetId: serverId,
      requestId: 'req-1',
    });

    await database.db.delete(server).where(eq(server.id, serverId));

    for (const table of ['membership', 'invite', 'channel', 'channel_member'] as const) {
      expect(await countRows(table)).toBe(0);
    }
    const [entry] = await database.db.select().from(auditEntry);
    expect(entry?.serverId).toBeNull();
  });
});
