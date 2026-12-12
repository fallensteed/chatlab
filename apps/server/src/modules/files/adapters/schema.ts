import { sql } from 'drizzle-orm';
import { bigint, check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { instant } from '../../../db/columns';
import { uuidV7 } from '../../../db/uuid-v7';
import { channel } from '../../channels';
import { appUser } from '../../identity';
import { message } from '../../messaging';
import { server } from '../../servers';

// The table of docs/data-model-servers.md#upload-upload-module-files; states follow docs/workflows.md.
export const upload = pgTable(
  'upload',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    serverId: uuid('server_id')
      .notNull()
      .references(() => server.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channel.id, { onDelete: 'cascade' }),
    uploaderId: uuid('uploader_id')
      .notNull()
      .references(() => appUser.id),
    /** Set only while attached; no cascade, because message rows are never hard-deleted under an upload. */
    messageId: uuid('message_id').references(() => message.id),
    /** `servers/{server_id}/channels/{channel_id}/{id}`; the filename never appears in it. */
    objectKey: text('object_key').notNull(),
    /** Shown to people only. */
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    state: text('state').notNull(),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    /** Set when the object store confirms the object is gone. */
    objectDeletedAt: instant('object_deleted_at'),
  },
  (table) => [
    uniqueIndex('upload_object_key_key').on(table.objectKey),
    index('upload_message_id_idx').on(table.messageId),
    index('upload_uploader_state_idx').on(table.uploaderId, table.state),
    index('upload_state_created_at_idx').on(table.state, table.createdAt),
    index('upload_server_id_idx').on(table.serverId),
    index('upload_channel_id_idx').on(table.channelId),
    check(
      'upload_state_check',
      sql`${table.state} IN ('requested', 'uploaded', 'attached', 'expired')`,
    ),
    check(
      'upload_message_id_check',
      sql`(${table.state} = 'attached') = (${table.messageId} IS NOT NULL)`,
    ),
    check('upload_size_bytes_check', sql`${table.sizeBytes} > 0`),
    check('upload_filename_length', sql`char_length(${table.filename}) BETWEEN 1 AND 255`),
  ],
);
