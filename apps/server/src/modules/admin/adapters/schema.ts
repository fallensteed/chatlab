import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { appUser } from '../../identity';

// Table of docs/data-model.md#app_setting-appsetting-module-admin. One row per known key;
// the check refuses keys the code does not know.
export const appSetting = pgTable(
  'app_setting',
  {
    key: text('key').primaryKey(),
    value: jsonb('value').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    updatedBy: uuid('updated_by').references(() => appUser.id),
  },
  (table) => [check('app_setting_key_check', sql`${table.key} IN ('server_creation')`)],
);
