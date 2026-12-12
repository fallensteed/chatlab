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
/** The least-privilege login every test pool uses (docs/data-model.md#database-roles). */
export const APP_ROLE = 'chatlab_app';
const ENV_FILE = new URL('../../../../.env.local', import.meta.url);

/** A dev secret from the environment, else from `.env.local`; never printed. */
function devSecret(name: string): string {
  const fromEnv = process.env[name];
  if (fromEnv) return fromEnv;
  const line = readFileSync(ENV_FILE, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} is not set; run ./scripts/dev.sh up postgres`);
  return line.slice(name.length + 1);
}

/** URL of the dev cluster's maintenance database, used to create and drop test databases. */
export function adminDatabaseUrl(): string {
  return `postgres://${POSTGRES_USER}:${encodeURIComponent(devSecret('CHATLAB_POSTGRES_PASSWORD'))}@${POSTGRES_ADDRESS}/chatlab`;
}

/** URL of the maintenance database as the application role; swap the name with `databaseUrl`. */
export function appRoleUrl(): string {
  return `postgres://${APP_ROLE}:${encodeURIComponent(devSecret('CHATLAB_APP_DB_PASSWORD'))}@${POSTGRES_ADDRESS}/chatlab`;
}

/** This Vitest worker's database, as the application role. */
export function workerAppUrl(): string {
  return databaseUrl(appRoleUrl(), workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1'));
}

/** Creates the cluster-wide application role once, with the password `./scripts/dev.sh` keeps. */
export async function ensureAppRole(adminUrl: string): Promise<void> {
  await withAdminClient(adminUrl, async (client) => {
    const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [
      APP_ROLE,
    ]);
    if (rowCount) return;
    const { rows } = await client.query<{ statement: string }>(
      'SELECT format($$CREATE ROLE %I LOGIN PASSWORD %L$$, $1::text, $2::text) AS statement',
      [APP_ROLE, devSecret('CHATLAB_APP_DB_PASSWORD')],
    );
    await client.query(rows[0]?.statement ?? '');
  });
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

/** Empties every application table as the owner (the app role may not TRUNCATE); the journal is kept. */
async function emptyTables(handle: DatabaseHandle): Promise<void> {
  const { rows } = await handle.pool.query<{ name: string }>(
    "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
  );
  if (rows.length === 0) return;
  await handle.pool.query(`TRUNCATE ${rows.map((row) => row.name).join(', ')} CASCADE`);
}

/**
 * Connects the calling test file to this worker's migrated database as the application
 * role and empties the tables (as the owner) before each test. Read `db` inside tests or
 * hooks, not at module level.
 */
export function useTestDatabase(): { readonly db: Database; readonly adminUrl: string } {
  let app: DatabaseHandle | undefined;
  let owner: DatabaseHandle | undefined;
  const adminUrl = inject('postgresAdminUrl');
  beforeAll(() => {
    app = connectDatabase(workerAppUrl());
    owner = connectDatabase(
      databaseUrl(adminUrl, workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1')),
      { maxConnections: 1 },
    );
  });
  beforeEach(async () => {
    await emptyTables(connected(owner));
  });
  afterAll(async () => {
    await app?.close();
    await owner?.close();
  });
  function connected(handle: DatabaseHandle | undefined): DatabaseHandle {
    if (!handle) throw new Error('useTestDatabase: the database is used before beforeAll ran');
    return handle;
  }
  return {
    get db() {
      return connected(app).db;
    },
    adminUrl,
  };
}
