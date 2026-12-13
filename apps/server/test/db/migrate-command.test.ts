import { afterEach, describe, expect, it } from 'vitest';
import { runMigrateCommand } from '../../src/db/migrate-command';
import { dropDatabase, recreateDatabase, useTestDatabase } from '../support/db';

const database = useTestDatabase();
const scratchName = `chatlab_test_${process.env['VITEST_POOL_ID'] ?? '1'}_migrate_command`;

describe('runMigrateCommand', () => {
  afterEach(async () => {
    await dropDatabase(database.adminUrl, scratchName);
  }, 30_000); // dropping a database waits for other workers' create and drop

  it('applies pending migrations and exits 0 without writing to stderr', async () => {
    const url = await recreateDatabase(database.adminUrl, scratchName);
    const errors: string[] = [];

    const code = await runMigrateCommand({ DATABASE_MIGRATION_URL: url }, (line) =>
      errors.push(line),
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
  });

  it('exits non-zero with one line on stderr when the database refuses the connection', async () => {
    const errors: string[] = [];

    const code = await runMigrateCommand(
      { DATABASE_MIGRATION_URL: 'postgres://owner:secret-pw@127.0.0.1:1/none' },
      (line) => errors.push(line),
    );

    expect(code).not.toBe(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^migration failed: /);
    expect(errors[0]).not.toContain('secret-pw');
  });

  it('exits non-zero naming the variable when DATABASE_MIGRATION_URL is missing', async () => {
    const errors: string[] = [];

    const code = await runMigrateCommand({}, (line) => errors.push(line));

    expect(code).not.toBe(0);
    expect(errors).toEqual(['DATABASE_MIGRATION_URL is required']);
  });
});
