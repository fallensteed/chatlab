import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { bytea, instant } from '../../../db/columns';
import { uuidV7 } from '../../../db/uuid-v7';
import { appUser } from '../../identity';

// Tables of docs/data-model-servers.md, module servers. Every child row goes when its server row goes.
const id = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidV7());

export const server = pgTable(
  'server',
  {
    id: id(),
    name: text('name').notNull(),
    visibility: text('visibility').notNull(),
    status: text('status').notNull().default('active'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => appUser.id),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    deletedAt: instant('deleted_at'),
  },
  (table) => [
    index('server_directory_idx')
      .on(table.visibility, table.name, table.id)
      .where(sql`${table.deletedAt} IS NULL AND ${table.status} = 'active'`),
    index('server_created_at_id_idx').on(table.createdAt, table.id),
    index('server_created_by_idx').on(table.createdBy),
    check('server_name_length', sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    check('server_visibility_check', sql`${table.visibility} IN ('public', 'invite_only')`),
    check('server_status_check', sql`${table.status} IN ('active', 'disabled')`),
  ],
);

const serverId = () =>
  uuid('server_id')
    .notNull()
    .references(() => server.id, { onDelete: 'cascade' });

export const membership = pgTable(
  'membership',
  {
    id: id(),
    serverId: serverId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id),
    role: text('role').notNull().default('member'),
    state: text('state').notNull(),
    banReason: text('ban_reason'),
    joinedAt: instant('joined_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('membership_server_user_key').on(table.serverId, table.userId),
    index('membership_user_id_active_idx')
      .on(table.userId)
      .where(sql`${table.state} = 'active'`),
    index('membership_server_state_id_idx').on(table.serverId, table.state, table.id),
    index('membership_owner_idx')
      .on(table.serverId)
      .where(sql`${table.role} = 'owner' AND ${table.state} = 'active'`),
    check('membership_role_check', sql`${table.role} IN ('owner', 'admin', 'moderator', 'member')`),
    check('membership_state_check', sql`${table.state} IN ('active', 'left', 'removed', 'banned')`),
    check('membership_ban_reason_length', sql`char_length(${table.banReason}) <= 500`),
    check(
      'membership_ban_reason_check',
      sql`${table.state} = 'banned' OR ${table.banReason} IS NULL`,
    ),
  ],
);

export const invite = pgTable(
  'invite',
  {
    id: id(),
    serverId: serverId(),
    codeHash: bytea('code_hash').notNull(),
    codeHint: text('code_hint').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => appUser.id),
    state: text('state').notNull(),
    maxUses: integer('max_uses'),
    uses: integer('uses').notNull().default(0),
    expiresAt: instant('expires_at').notNull(),
    createdAt: instant('created_at').notNull(),
    endedAt: instant('ended_at'),
  },
  (table) => [
    uniqueIndex('invite_code_hash_key').on(table.codeHash),
    index('invite_server_id_id_idx').on(table.serverId, table.id.desc().nullsFirst()),
    index('invite_expires_at_active_idx')
      .on(table.expiresAt)
      .where(sql`${table.state} = 'active'`),
    index('invite_created_by_idx').on(table.createdBy),
    check('invite_code_hint_length', sql`char_length(${table.codeHint}) = 4`),
    check(
      'invite_state_check',
      sql`${table.state} IN ('active', 'exhausted', 'expired', 'revoked')`,
    ),
    check('invite_max_uses_check', sql`${table.maxUses} BETWEEN 1 AND 1000`),
    check(
      'invite_uses_check',
      sql`${table.uses} >= 0 AND (${table.maxUses} IS NULL OR ${table.uses} <= ${table.maxUses})`,
    ),
    check(
      'invite_expires_at_check',
      sql`${table.expiresAt} <= ${table.createdAt} + interval '30 days'`,
    ),
    check('invite_ended_at_check', sql`(${table.state} = 'active') = (${table.endedAt} IS NULL)`),
  ],
);
