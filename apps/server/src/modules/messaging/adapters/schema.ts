import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { instant } from '../../../db/columns';
import { uuidV7 } from '../../../db/uuid-v7';
import { channel } from '../../channels';
import { appUser } from '../../identity';
import { server } from '../../servers';

// Tables of docs/data-model-servers.md, module messaging.
const serverId = () =>
  uuid('server_id')
    .notNull()
    .references(() => server.id, { onDelete: 'cascade' });

const channelId = () =>
  uuid('channel_id')
    .notNull()
    .references(() => channel.id, { onDelete: 'cascade' });

export const message = pgTable(
  'message',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    serverId: serverId(),
    channelId: channelId(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => appUser.id),
    /** The channel seq of its creation (ADR-016). */
    seq: bigint('seq', { mode: 'number' }).notNull(),
    /** Client-chosen idempotency key, unique per channel and author. */
    clientKey: uuid('client_key').notNull(),
    /** NULL once the message is deleted; the text is erased in the deleting transaction. */
    body: text('body'),
    state: text('state').notNull().default('live'),
    createdAt: instant('created_at').notNull(),
    editedAt: instant('edited_at'),
    deletedAt: instant('deleted_at'),
    deletedBy: uuid('deleted_by').references(() => appUser.id),
  },
  (table) => [
    uniqueIndex('message_channel_seq_key').on(table.channelId, table.seq),
    uniqueIndex('message_channel_author_client_key_key').on(
      table.channelId,
      table.authorId,
      table.clientKey,
    ),
    index('message_server_id_idx').on(table.serverId),
    index('message_author_id_idx').on(table.authorId),
    index('message_deleted_by_idx').on(table.deletedBy),
    check('message_state_check', sql`${table.state} IN ('live', 'deleted')`),
    // A live message must carry a body; the state check below only ties NULL to deletion.
    check(
      'message_body_length',
      sql`${table.state} = 'deleted' OR (${table.body} IS NOT NULL AND char_length(${table.body}) BETWEEN 1 AND 4000)`,
    ),
    check(
      'message_state_fields_check',
      sql`(${table.state} = 'deleted') = (${table.body} IS NULL AND ${table.deletedAt} IS NOT NULL)`,
    ),
  ],
);

/** The replay log of ADR-016; it holds references only, never message text. */
export const channelEvent = pgTable(
  'channel_event',
  {
    serverId: serverId(),
    channelId: channelId(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => message.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => appUser.id),
    at: instant('at').notNull(),
  },
  (table) => [
    primaryKey({ name: 'channel_event_pkey', columns: [table.channelId, table.seq] }),
    index('channel_event_at_idx').on(table.at),
    index('channel_event_server_id_idx').on(table.serverId),
    index('channel_event_message_id_idx').on(table.messageId),
    index('channel_event_actor_id_idx').on(table.actorId),
    check(
      'channel_event_type_check',
      sql`${table.type} IN ('messageCreated', 'messageEdited', 'messageDeleted')`,
    ),
  ],
);

/** How far a user has read a channel; only ever moves forward. */
export const readState = pgTable(
  'read_state',
  {
    serverId: serverId(),
    channelId: channelId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ name: 'read_state_pkey', columns: [table.userId, table.channelId] }),
    index('read_state_server_id_idx').on(table.serverId),
    index('read_state_channel_id_idx').on(table.channelId),
    check('read_state_last_read_seq_check', sql`${table.lastReadSeq} >= 0`),
  ],
);
