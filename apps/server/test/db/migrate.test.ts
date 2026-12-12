import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../src/db/client';
import { applyMigrations } from '../../src/db/migrate';
import { dropDatabase, recreateDatabase, useTestDatabase } from '../support/db';

const database = useTestDatabase();
const journalFile = new URL('../../drizzle/meta/_journal.json', import.meta.url);
const migrationCount = (JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: unknown[] })
  .entries.length;
const scratchName = `chatlab_test_${process.env['VITEST_POOL_ID'] ?? '1'}_migrate`;

async function tableNames(url: string): Promise<string[]> {
  const handle = connectDatabase(url);
  try {
    const result = await handle.db.execute<{ tablename: string }>(
      sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    return result.rows.map((row) => row.tablename);
  } finally {
    await handle.close();
  }
}

describe('applyMigrations', () => {
  afterEach(async () => {
    await dropDatabase(database.adminUrl, scratchName);
  }, 30_000); // dropping a database waits for other workers' create and drop

  it('runs twice on an empty database without error and creates the Phase 2 to 6 tables', async () => {
    const url = await recreateDatabase(database.adminUrl, scratchName);
    await applyMigrations(url);
    await applyMigrations(url);
    expect(await tableNames(url)).toEqual([
      'app_setting',
      'app_user',
      'audit_entry',
      'channel',
      'channel_event',
      'channel_member',
      'invite',
      'login_attempt',
      'membership',
      'message',
      'read_state',
      'server',
      'session',
      'upload',
    ]);
  });

  it('lets two concurrent runs finish without applying a file twice', async () => {
    const url = await recreateDatabase(database.adminUrl, scratchName);
    await Promise.all([applyMigrations(url), applyMigrations(url)]);
    const handle = connectDatabase(url);
    try {
      const journal = await handle.db.execute<{ count: string }>(
        sql`SELECT count(*) AS count FROM drizzle.__drizzle_migrations`,
      );
      expect(Number(journal.rows[0]?.count)).toBe(migrationCount);
    } finally {
      await handle.close();
    }
  });
});
