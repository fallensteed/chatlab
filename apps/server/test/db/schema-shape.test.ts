import { describe, expect, it } from 'vitest';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { appUser, loginAttempt, session } from '../../src/modules/identity/adapters/schema';

const byName = (left: string, right: string) => left.localeCompare(right);

// The keys docs/data-model.md promises for each Phase 2 table, by constraint name.
function shape(table: PgTable) {
  const config = getTableConfig(table);
  return {
    indexes: config.indexes.map((index) => index.config.name ?? '').sort(byName),
    checks: config.checks.map((check) => check.name).sort(byName),
    references: config.foreignKeys.map((key) => {
      const reference = key.reference();
      return `${reference.columns[0]?.name ?? '?'} -> ${getTableConfig(reference.foreignTable).name}`;
    }),
  };
}

describe('Phase 2 schema matches docs/data-model.md', () => {
  it('app_user: unique sign-in key, list index, length and status checks', () => {
    expect(shape(appUser)).toEqual({
      indexes: ['app_user_created_at_id_idx', 'app_user_issuer_subject_key'],
      checks: ['app_user_display_name_length', 'app_user_status_check'],
      references: [],
    });
  });

  it('session: token lookup, active-by-user and cleanup indexes, state checks, user FK', () => {
    expect(shape(session)).toEqual({
      indexes: ['session_ended_at_idx', 'session_token_hash_key', 'session_user_id_active_idx'],
      checks: ['session_ended_at_check', 'session_state_check'],
      references: ['user_id -> app_user'],
    });
  });

  it('login_attempt: unique binding and state hashes, cleanup index, return path check', () => {
    expect(shape(loginAttempt)).toEqual({
      indexes: [
        'login_attempt_binding_hash_key',
        'login_attempt_expires_at_idx',
        'login_attempt_state_hash_key',
      ],
      checks: ['login_attempt_return_path_check'],
      references: [],
    });
  });

  it('audit_entry: server and app list indexes, actor FK and index, source address check', () => {
    expect(shape(auditEntry)).toEqual({
      indexes: [
        'audit_entry_actor_id_idx',
        'audit_entry_at_id_idx',
        'audit_entry_server_at_id_idx',
      ],
      checks: ['audit_entry_source_address_check'],
      references: ['actor_id -> app_user'],
    });
  });
});
