import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** From a bundled `dist/*.mjs` the SQL sits beside it (build.mjs copies it); from `src/db` it is two levels up. */
const BUNDLED_MIGRATIONS = fileURLToPath(new URL('./drizzle', import.meta.url));
const SOURCE_MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));
const MIGRATIONS_FOLDER = existsSync(BUNDLED_MIGRATIONS) ? BUNDLED_MIGRATIONS : SOURCE_MIGRATIONS;

/** Arbitrary constant naming the advisory lock that serialises concurrent migration runs. */
const MIGRATION_LOCK_KEY = 4_242_017;

/**
 * Applies the checked-in SQL migrations that have not run yet, in order. Safe to call on
 * every start: applied files are recorded and skipped, and a second replica starting at
 * the same moment waits for the lock instead of applying a file twice.
 */
export async function applyMigrations(databaseUrl: string): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await client.end(); // ending the session releases the lock
  }
}
