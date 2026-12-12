import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { instant } from '../../../db/columns';
import { uuidV7 } from '../../../db/uuid-v7';
import { appUser } from '../../identity';
import { server } from '../../servers';

// Tables of docs/data-model-servers.md, module channels.
const serverId = () =>
  uuid('server_id')
    .notNull()
    .references(() => server.id, { onDelete: 'cascade' });

export const channel = pgTable(
  'channel',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    serverId: serverId(),
    name: text('name').notNull(),
    topic: text('topic').notNull().default(''),
    visibility: text('visibility').notNull().default('public'),
    /** Server-internal order; never sent to clients, its gaps would reveal hidden private channels. */
    position: integer('position').notNull(),
    /** Raised only by `UPDATE ... RETURNING` in the message write (ADR-016). */
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    deletedAt: instant('deleted_at'),
  },
  (table) => [
    uniqueIndex('channel_server_name_key')
      .on(table.serverId, sql`lower(${table.name})`)
      .where(sql`${table.deletedAt} IS NULL`),
    index('channel_server_position_id_idx')
      .on(table.serverId, table.position, table.id)
      .where(sql`${table.deletedAt} IS NULL`),
    check('channel_name_length', sql`char_length(${table.name}) BETWEEN 1 AND 80`),
    check('channel_topic_length', sql`char_length(${table.topic}) <= 250`),
    check('channel_visibility_check', sql`${table.visibility} IN ('public', 'private')`),
    check('channel_position_check', sql`${table.position} >= 0`),
  ],
);

/** A read grant to a private channel (ADR-015 P1-8). */
export const channelMember = pgTable(
  'channel_member',
  {
    serverId: serverId(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channel.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    addedBy: uuid('added_by')
      .notNull()
      .references(() => appUser.id),
    addedAt: instant('added_at').notNull(),
  },
  (table) => [
    primaryKey({ name: 'channel_member_pkey', columns: [table.channelId, table.userId] }),
    index('channel_member_server_user_idx').on(table.serverId, table.userId),
    index('channel_member_user_id_idx').on(table.userId),
    index('channel_member_added_by_idx').on(table.addedBy),
  ],
);
