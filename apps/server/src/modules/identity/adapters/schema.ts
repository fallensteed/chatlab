import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea } from '../../../db/columns';
import { uuidV7 } from '../../../db/uuid-v7';

// Tables of docs/data-model.md, module identity. Times are supplied by the code, never defaulted.
const instant = (name: string) => timestamp(name, { withTimezone: true });

export const appUser = pgTable(
  'app_user',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    displayName: text('display_name').notNull(),
    email: text('email'),
    isAppAdmin: boolean('is_app_admin').notNull().default(false),
    status: text('status').notNull().default('active'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('app_user_issuer_subject_key').on(table.issuer, table.subject),
    index('app_user_created_at_id_idx').on(table.createdAt, table.id),
    check('app_user_display_name_length', sql`char_length(${table.displayName}) BETWEEN 1 AND 80`),
    check('app_user_status_check', sql`${table.status} IN ('active', 'disabled')`),
  ],
);

export const session = pgTable(
  'session',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    tokenHash: bytea('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    state: text('state').notNull().default('active'),
    createdAt: instant('created_at').notNull(),
    lastSeenAt: instant('last_seen_at').notNull(),
    idleExpiresAt: instant('idle_expires_at').notNull(),
    absoluteExpiresAt: instant('absolute_expires_at').notNull(),
    endedAt: instant('ended_at'),
  },
  (table) => [
    uniqueIndex('session_token_hash_key').on(table.tokenHash),
    index('session_user_id_active_idx')
      .on(table.userId)
      .where(sql`${table.state} = 'active'`),
    index('session_ended_at_idx').on(table.endedAt),
    check('session_state_check', sql`${table.state} IN ('active', 'expired', 'revoked')`),
    check('session_ended_at_check', sql`(${table.state} = 'active') = (${table.endedAt} IS NULL)`),
  ],
);

export const loginAttempt = pgTable(
  'login_attempt',
  {
    id: uuid('id')
      .primaryKey()
      .$defaultFn(() => uuidV7()),
    bindingHash: bytea('binding_hash').notNull(),
    stateHash: bytea('state_hash').notNull(),
    nonce: text('nonce').notNull(),
    codeVerifier: text('code_verifier').notNull(),
    returnPath: text('return_path').notNull(),
    expiresAt: instant('expires_at').notNull(),
  },
  (table) => [
    uniqueIndex('login_attempt_binding_hash_key').on(table.bindingHash),
    uniqueIndex('login_attempt_state_hash_key').on(table.stateHash),
    index('login_attempt_expires_at_idx').on(table.expiresAt),
    check(
      'login_attempt_return_path_check',
      sql`char_length(${table.returnPath}) BETWEEN 1 AND 512 AND left(${table.returnPath}, 1) = '/'`,
    ),
  ],
);
