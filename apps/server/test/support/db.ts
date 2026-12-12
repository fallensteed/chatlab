import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import pg from 'pg';
import { connectDatabase, type Database, type DatabaseHandle } from '../../src/db/client';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresAdminUrl: string;
  }
}

const POSTGRES_ADDRESS = '127.0.0.1:15432'; // ADR-007
const POSTGRES_USER = 'chatlab';
const ENV_FILE = new URL('../../../../.env.local', import.meta.url);

/** The dev password from the environment, else from `.env.local`; never printed. */
function postgresPassword(): string {
  const fromEnv = process.env['CHATLAB_POSTGRES_PASSWORD'];
  if (fromEnv) return fromEnv;
  const line = readFileSync(ENV_FILE, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith('CHATLAB_POSTGRES_PASSWORD='));
  if (!line)
    throw new Error('CHATLAB_POSTGRES_PASSWORD is not set; run ./scripts/dev.sh up postgres');
  return line.slice('CHATLAB_POSTGRES_PASSWORD='.length);
}

/** URL of the dev cluster's maintenance database, used to create and drop test databases. */
export function adminDatabaseUrl(): string {
  return `postgres://${POSTGRES_USER}:${encodeURIComponent(postgresPassword())}@${POSTGRES_ADDRESS}/chatlab`;
}

export function databaseUrl(baseUrl: string, name: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

export function workerDatabaseName(poolId: number | string): string {
  return `chatlab_test_${String(poolId)}`;
}

/** Drops the database if it exists, creates it empty and returns its URL. */
export async function recreateDatabase(adminUrl: string, name: string): Promise<string> {
  await withAdminClient(adminUrl, async (client) => {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${name}"`);
  });
  return databaseUrl(adminUrl, name);
}

export async function dropDatabase(adminUrl: string, name: string): Promise<void> {
  await withAdminClient(adminUrl, (client) =>
    client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
  );
}

async function withAdminClient<T>(
  adminUrl: string,
  work: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Empties every application table; the migration journal (schema `drizzle`) is kept. */
async function emptyTables(handle: DatabaseHandle): Promise<void> {
  const { rows } = await handle.pool.query<{ name: string }>(
    "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
  );
  if (rows.length === 0) return;
  await handle.pool.query(`TRUNCATE ${rows.map((row) => row.name).join(', ')} CASCADE`);
}

/**
 * Connects the calling test file to this worker's migrated database and empties the
 * tables before each test. Read `db` inside tests or hooks, not at module level.
 */
export function useTestDatabase(): { readonly db: Database; readonly adminUrl: string } {
  let handle: DatabaseHandle | undefined;
  const adminUrl = inject('postgresAdminUrl');
  beforeAll(() => {
    const name = workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1');
    handle = connectDatabase(databaseUrl(adminUrl, name));
  });
  beforeEach(async () => {
    await emptyTables(connected());
  });
  afterAll(async () => {
    await handle?.close();
  });
  function connected(): DatabaseHandle {
    if (!handle) throw new Error('useTestDatabase: the database is used before beforeAll ran');
    return handle;
  }
  return {
    get db() {
      return connected().db;
    },
    adminUrl,
  };
}
