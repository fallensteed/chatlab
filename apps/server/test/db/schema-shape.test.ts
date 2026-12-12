import { describe, expect, it } from 'vitest';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { appSetting } from '../../src/modules/admin/adapters/schema';
import { auditEntry } from '../../src/modules/audit/adapters/schema';
import { channel, channelMember } from '../../src/modules/channels/adapters/schema';
import { upload } from '../../src/modules/files/adapters/schema';
import { channelEvent, message, readState } from '../../src/modules/messaging/adapters/schema';
import { appUser, loginAttempt, session } from '../../src/modules/identity/adapters/schema';
import { invite, membership, server } from '../../src/modules/servers/adapters/schema';

const byName = (left: string, right: string) => left.localeCompare(right);

// The keys docs/data-model.md promises for each Phase 2 table, by constraint name.
function shape(table: PgTable) {
  const config = getTableConfig(table);
  return {
    indexes: config.indexes.map((index) => index.config.name ?? '').sort(byName),
    checks: config.checks.map((check) => check.name).sort(byName),
    references: config.foreignKeys.map((key) => {
      const reference = key.reference();
      const onDelete = key.onDelete && key.onDelete !== 'no action' ? ` ${key.onDelete}` : '';
      return `${reference.columns[0]?.name ?? '?'} -> ${getTableConfig(reference.foreignTable).name}${onDelete}`;
    }),
  };
}

// Columns as `name type [not null]`, in declaration order, plus a composite primary key.
function columns(table: PgTable) {
  const config = getTableConfig(table);
  return {
    columns: config.columns.map(
      (column) => `${column.name} ${column.getSQLType()}${column.notNull ? ' not null' : ''}`,
    ),
    primaryKey: config.primaryKeys.flatMap((key) => key.columns.map((column) => column.name)),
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
      references: ['user_id -> app_user cascade'],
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
      references: ['actor_id -> app_user', 'server_id -> server set null'],
    });
  });
});

describe('Phase 3 schema matches docs/data-model-servers.md', () => {
  it('server: columns, directory, app list and FK indexes, name, visibility and status checks', () => {
    expect(columns(server)).toEqual({
      columns: [
        'id uuid not null',
        'name text not null',
        'visibility text not null',
        'status text not null',
        'created_by uuid not null',
        'created_at timestamp with time zone not null',
        'updated_at timestamp with time zone not null',
        'deleted_at timestamp with time zone',
      ],
      primaryKey: [],
    });
    expect(shape(server)).toEqual({
      indexes: ['server_created_at_id_idx', 'server_created_by_idx', 'server_directory_idx'],
      checks: ['server_name_length', 'server_status_check', 'server_visibility_check'],
      references: ['created_by -> app_user'],
    });
  });

  it('membership: columns, one row per pair, list and last-owner indexes, role, state and ban checks', () => {
    expect(columns(membership)).toEqual({
      columns: [
        'id uuid not null',
        'server_id uuid not null',
        'user_id uuid not null',
        'role text not null',
        'state text not null',
        'ban_reason text',
        'joined_at timestamp with time zone not null',
        'updated_at timestamp with time zone not null',
      ],
      primaryKey: [],
    });
    expect(shape(membership)).toEqual({
      indexes: [
        'membership_owner_idx',
        'membership_server_state_id_idx',
        'membership_server_user_key',
        'membership_user_id_active_idx',
      ],
      checks: [
        'membership_ban_reason_check',
        'membership_ban_reason_length',
        'membership_role_check',
        'membership_state_check',
      ],
      references: ['server_id -> server cascade', 'user_id -> app_user'],
    });
  });

  it('invite: columns, code lookup, list, expiry and FK indexes, use, expiry and state checks', () => {
    expect(columns(invite)).toEqual({
      columns: [
        'id uuid not null',
        'server_id uuid not null',
        'code_hash bytea not null',
        'code_hint text not null',
        'created_by uuid not null',
        'state text not null',
        'max_uses integer',
        'uses integer not null',
        'expires_at timestamp with time zone not null',
        'created_at timestamp with time zone not null',
        'ended_at timestamp with time zone',
      ],
      primaryKey: [],
    });
    expect(shape(invite)).toEqual({
      indexes: [
        'invite_code_hash_key',
        'invite_created_by_idx',
        'invite_expires_at_active_idx',
        'invite_server_id_id_idx',
      ],
      checks: [
        'invite_code_hint_length',
        'invite_ended_at_check',
        'invite_expires_at_check',
        'invite_max_uses_check',
        'invite_state_check',
        'invite_uses_check',
      ],
      references: ['server_id -> server cascade', 'created_by -> app_user'],
    });
  });

  it('channel: columns, live-name key and list index, name, topic, visibility and position checks', () => {
    expect(columns(channel)).toEqual({
      columns: [
        'id uuid not null',
        'server_id uuid not null',
        'name text not null',
        'topic text not null',
        'visibility text not null',
        'position integer not null',
        'last_seq bigint not null',
        'created_at timestamp with time zone not null',
        'updated_at timestamp with time zone not null',
        'deleted_at timestamp with time zone',
      ],
      primaryKey: [],
    });
    expect(shape(channel)).toEqual({
      indexes: ['channel_server_name_key', 'channel_server_position_id_idx'],
      checks: [
        'channel_name_length',
        'channel_position_check',
        'channel_topic_length',
        'channel_visibility_check',
      ],
      references: ['server_id -> server cascade'],
    });
  });

  it('channel_member: columns, composite key, list and FK indexes, cascades from server and channel', () => {
    expect(columns(channelMember)).toEqual({
      columns: [
        'server_id uuid not null',
        'channel_id uuid not null',
        'user_id uuid not null',
        'added_by uuid not null',
        'added_at timestamp with time zone not null',
      ],
      primaryKey: ['channel_id', 'user_id'],
    });
    expect(shape(channelMember)).toEqual({
      indexes: [
        'channel_member_added_by_idx',
        'channel_member_server_user_idx',
        'channel_member_user_id_idx',
      ],
      checks: [],
      references: [
        'server_id -> server cascade',
        'channel_id -> channel cascade',
        'user_id -> app_user',
        'added_by -> app_user',
      ],
    });
  });
});

describe('Phase 4 schema matches docs/data-model-servers.md', () => {
  it('message: columns, channel seq and idempotency keys, state checks, cascades from server and channel', () => {
    expect(columns(message)).toEqual({
      columns: [
        'id uuid not null',
        'server_id uuid not null',
        'channel_id uuid not null',
        'author_id uuid not null',
        'seq bigint not null',
        'client_key uuid not null',
        'body text',
        'state text not null',
        'created_at timestamp with time zone not null',
        'edited_at timestamp with time zone',
        'deleted_at timestamp with time zone',
        'deleted_by uuid',
      ],
      primaryKey: [],
    });
    expect(shape(message)).toEqual({
      indexes: [
        'message_author_id_idx',
        'message_channel_author_client_key_key',
        'message_channel_seq_key',
        'message_deleted_by_idx',
        'message_server_id_idx',
      ],
      checks: ['message_body_length', 'message_state_check', 'message_state_fields_check'],
      references: [
        'server_id -> server cascade',
        'channel_id -> channel cascade',
        'author_id -> app_user',
        'deleted_by -> app_user',
      ],
    });
  });

  it('channel_event: columns, composite key, prune and FK indexes, type check, cascades', () => {
    expect(columns(channelEvent)).toEqual({
      columns: [
        'server_id uuid not null',
        'channel_id uuid not null',
        'seq bigint not null',
        'type text not null',
        'message_id uuid not null',
        'actor_id uuid not null',
        'at timestamp with time zone not null',
      ],
      primaryKey: ['channel_id', 'seq'],
    });
    expect(shape(channelEvent)).toEqual({
      indexes: [
        'channel_event_actor_id_idx',
        'channel_event_at_idx',
        'channel_event_message_id_idx',
        'channel_event_server_id_idx',
      ],
      checks: ['channel_event_type_check'],
      references: [
        'server_id -> server cascade',
        'channel_id -> channel cascade',
        'message_id -> message cascade',
        'actor_id -> app_user',
      ],
    });
  });

  it('read_state: columns, composite key, FK indexes, non-negative check, cascades', () => {
    expect(columns(readState)).toEqual({
      columns: [
        'server_id uuid not null',
        'channel_id uuid not null',
        'user_id uuid not null',
        'last_read_seq bigint not null',
        'updated_at timestamp with time zone not null',
      ],
      primaryKey: ['user_id', 'channel_id'],
    });
    expect(shape(readState)).toEqual({
      indexes: ['read_state_channel_id_idx', 'read_state_server_id_idx'],
      checks: ['read_state_last_read_seq_check'],
      references: [
        'server_id -> server cascade',
        'channel_id -> channel cascade',
        'user_id -> app_user',
      ],
    });
  });
});

describe('Phase 5 schema matches docs/data-model-servers.md', () => {
  it('upload: columns, unique object key, list, pending, expiry and cascade indexes, state checks', () => {
    expect(columns(upload)).toEqual({
      columns: [
        'id uuid not null',
        'server_id uuid not null',
        'channel_id uuid not null',
        'uploader_id uuid not null',
        'message_id uuid',
        'object_key text not null',
        'filename text not null',
        'content_type text not null',
        'size_bytes bigint not null',
        'state text not null',
        'created_at timestamp with time zone not null',
        'updated_at timestamp with time zone not null',
        'object_deleted_at timestamp with time zone',
      ],
      primaryKey: [],
    });
    expect(shape(upload)).toEqual({
      indexes: [
        'upload_channel_id_idx',
        'upload_message_id_idx',
        'upload_object_key_key',
        'upload_server_id_idx',
        'upload_state_created_at_idx',
        'upload_uploader_state_idx',
      ],
      checks: [
        'upload_filename_length',
        'upload_message_id_check',
        'upload_size_bytes_check',
        'upload_state_check',
      ],
      references: [
        'server_id -> server cascade',
        'channel_id -> channel cascade',
        'uploader_id -> app_user',
        'message_id -> message',
      ],
    });
  });
});

describe('Phase 6 schema matches docs/data-model.md', () => {
  it('app_setting: key primary key with the known-key check, updated_by FK', () => {
    expect(shape(appSetting)).toEqual({
      indexes: [],
      checks: ['app_setting_key_check'],
      references: ['updated_by -> app_user'],
    });
  });

  it('audit_entry: channel_id is a nullable uuid without a foreign key', () => {
    const channelColumn = getTableConfig(auditEntry).columns.find(
      (column) => column.name === 'channel_id',
    );
    expect(channelColumn?.getSQLType()).toBe('uuid');
    expect(channelColumn?.notNull).toBe(false);
    expect(shape(auditEntry).references).not.toContainEqual(expect.stringMatching(/^channel_id/));
  });
});
