import { sql } from 'drizzle-orm';
import { check, index, inet, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uuidV7 } from '../../../db/uuid-v7';
import { appUser } from '../../identity';
import { server } from '../../servers';

// Table of docs/data-model.md#audit_entry-auditentry-module-audit. App-wide entries have no
// server; a purged server leaves its entries with server_id NULL.
export const auditEntry = pgTable(
  'audit_entry',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    at: timestamp('at', { withTimezone: true }).notNull(),
    actorId: uuid('actor_id').references(() => appUser.id),
    serverId: uuid('server_id').references(() => server.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id'),
    // No FK: the entry outlives a purged channel; audit.listServer filters on it (ADR-021 item 1).
    channelId: uuid('channel_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    requestId: text('request_id').notNull(),
    sourceAddress: inet('source_address'),
  },
  (table) => [
    index('audit_entry_server_at_id_idx').on(table.serverId, table.at.desc(), table.id),
    index('audit_entry_at_id_idx').on(table.at.desc(), table.id),
    index('audit_entry_actor_id_idx').on(table.actorId),
    check(
      'audit_entry_source_address_check',
      sql`${table.sourceAddress} IS NULL OR ${table.action} LIKE 'auth.%'`,
    ),
  ],
);
