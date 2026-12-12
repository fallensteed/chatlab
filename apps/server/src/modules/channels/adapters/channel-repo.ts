import { channelVisibilitySchema } from '@chatlab/contracts';
import { and, asc, count, eq, inArray, isNull, max, ne, or, sql } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { ChannelRecord, ChannelRepo } from '../domain/ports';
import { channel, channelMember } from './schema';

const channelColumns = {
  id: channel.id,
  serverId: channel.serverId,
  name: channel.name,
  topic: channel.topic,
  visibility: channel.visibility,
  position: channel.position,
  lastSeq: channel.lastSeq,
  deletedAt: channel.deletedAt,
};

type ChannelRow = Omit<ChannelRecord, 'visibility'> & { visibility: string };

/** The visibility column is guarded by a CHECK constraint; parsing makes the type honest. */
const toChannel = (row: ChannelRow): ChannelRecord => ({
  ...row,
  visibility: channelVisibilitySchema.parse(row.visibility),
});

function first<Row>(rows: Row[]): Row {
  const [row] = rows;
  if (row === undefined) throw new Error('statement returned no row');
  return row;
}

const isLive = (serverId: string) => and(eq(channel.serverId, serverId), isNull(channel.deletedAt));

type Finders = Pick<ChannelRepo, 'findChannel' | 'isChannelMember'>;
type Queries = Pick<ChannelRepo, 'liveStats' | 'isNameTaken' | 'listVisible'>;
type Inserts = Pick<ChannelRepo, 'insert' | 'addMember'>;
type Changes = Pick<ChannelRepo, 'update' | 'softDelete' | 'setPosition' | 'deleteMemberships'>;

const findersOf = (tx: Queryable): Finders => ({
  async findChannel(channelId) {
    const rows = await tx.select(channelColumns).from(channel).where(eq(channel.id, channelId));
    const row = rows[0];
    return row ? toChannel(row) : null;
  },
  async isChannelMember(channelId, userId) {
    const rows = await tx
      .select({ userId: channelMember.userId })
      .from(channelMember)
      .where(and(eq(channelMember.channelId, channelId), eq(channelMember.userId, userId)));
    return rows.length > 0;
  },
});

const queriesOf = (tx: Queryable): Queries => ({
  async liveStats(serverId) {
    const row = first(
      await tx
        .select({ total: count(), highest: max(channel.position) })
        .from(channel)
        .where(isLive(serverId)),
    );
    return { count: row.total, highestPosition: row.highest ?? -1 };
  },
  async isNameTaken(serverId, name, exceptChannelId) {
    const sameName = sql`lower(${channel.name}) = lower(${name})`;
    const others = exceptChannelId ? ne(channel.id, exceptChannelId) : undefined;
    const rows = await tx
      .select({ id: channel.id })
      .from(channel)
      .where(and(isLive(serverId), sameName, others));
    return rows.length > 0;
  },
  async listVisible(serverId, userId) {
    const granted = tx
      .select({ id: channelMember.channelId })
      .from(channelMember)
      .where(eq(channelMember.userId, userId));
    const rows = await tx
      .select(channelColumns)
      .from(channel)
      .where(
        and(isLive(serverId), or(eq(channel.visibility, 'public'), inArray(channel.id, granted))),
      )
      .orderBy(asc(channel.position), asc(channel.id));
    return rows.map(toChannel);
  },
});

const insertsOf = (tx: Queryable): Inserts => ({
  async insert(input) {
    const row = first(
      await tx
        .insert(channel)
        .values({
          serverId: input.serverId,
          name: input.name,
          topic: input.topic,
          visibility: input.visibility,
          position: input.position,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning(channelColumns),
    );
    return toChannel(row);
  },
  async addMember(channelId, serverId, userId, now) {
    await tx
      .insert(channelMember)
      .values({ channelId, serverId, userId, addedBy: userId, addedAt: now });
  },
});

const changesOf = (tx: Queryable): Changes => ({
  async update(channelId, changes, now) {
    const row = first(
      await tx
        .update(channel)
        .set({ name: changes.name, topic: changes.topic, updatedAt: now })
        .where(eq(channel.id, channelId))
        .returning(channelColumns),
    );
    return toChannel(row);
  },
  async softDelete(channelId, now) {
    await tx
      .update(channel)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(channel.id, channelId));
  },
  async setPosition(channelId, position, now) {
    await tx.update(channel).set({ position, updatedAt: now }).where(eq(channel.id, channelId));
  },
  async deleteMemberships(serverId, userId) {
    await tx
      .delete(channelMember)
      .where(and(eq(channelMember.serverId, serverId), eq(channelMember.userId, userId)));
  },
});

/** The channel repository over a database or an open transaction. */
export function createChannelRepo(tx: Queryable): ChannelRepo {
  return {
    ...findersOf(tx),
    ...queriesOf(tx),
    ...insertsOf(tx),
    ...changesOf(tx),
    async lockServerChannels(serverId) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${serverId}, 0))`);
    },
  };
}
