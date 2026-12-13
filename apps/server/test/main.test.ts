import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it } from 'vitest';
import pg from 'pg';
import { ConfigError } from '../src/config';
import { InsecureIssuerError } from '../src/modules/identity/adapters/oidc-client';
import { start } from '../src/main';
import {
  appRoleUrl,
  databaseUrl,
  dropDatabase,
  recreateDatabase,
  workerAppUrl,
  workerDatabaseName,
} from './support/db';

const adminUrl = inject('postgresAdminUrl');
const scratchName = `chatlab_test_${process.env['VITEST_POOL_ID'] ?? '1'}_start`;
const journalFile = new URL('../drizzle/meta/_journal.json', import.meta.url);
const migrationCount = (JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: unknown[] })
  .entries.length;

const baseEnv = {
  OIDC_ISSUER: 'https://issuer.example',
  OIDC_CLIENT_ID: 'chatlab',
  PUBLIC_ORIGIN: 'http://127.0.0.1:15173',
  PORT: '0',
};

async function appliedMigrations(url: string): Promise<number> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const result = await client.query<{ count: string }>(
      'SELECT count(*) AS count FROM drizzle.__drizzle_migrations',
    );
    return Number(result.rows[0]?.count);
  } finally {
    await client.end();
  }
}

const DATABASE_HOOK_TIMEOUT_MS = 30_000; // creating and dropping a database waits for other workers

describe('start', () => {
  const env = {
    ...baseEnv,
    DATABASE_URL: workerAppUrl(),
    DATABASE_MIGRATION_URL: databaseUrl(
      adminUrl,
      workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1'),
    ),
  };

  afterAll(async () => {
    await dropDatabase(adminUrl, scratchName);
  }, DATABASE_HOOK_TIMEOUT_MS);

  it(
    'applies every migration to an empty database before listening, and none on a second start',
    async () => {
      const scratchUrl = await recreateDatabase(adminUrl, scratchName);
      const scratchEnv = {
        ...env,
        DATABASE_URL: databaseUrl(appRoleUrl(), scratchName),
        DATABASE_MIGRATION_URL: scratchUrl,
      };

      const first = await start(scratchEnv);
      expect(await appliedMigrations(scratchUrl)).toBe(migrationCount);
      await first.close();

      const second = await start(scratchEnv);
      expect(await appliedMigrations(scratchUrl)).toBe(migrationCount);
      await second.close();
    },
    DATABASE_HOOK_TIMEOUT_MS,
  );

  it('starts without touching the owner connection when MIGRATE_ON_START is false', async () => {
    const unreachableOwnerUrl = 'postgres://owner:unused@127.0.0.1:1/unreachable';

    const app = await start({
      ...env,
      DATABASE_MIGRATION_URL: unreachableOwnerUrl,
      MIGRATE_ON_START: 'false',
    });

    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    await app.close();
  });

  it('listens on loopback and answers healthz', async () => {
    const app = await start(env);

    const response = await app.inject({ method: 'GET', url: '/healthz' });
    const address = app.server.address();

    expect(response.statusCode).toBe(200);
    expect(address).toMatchObject({ address: '127.0.0.1' });
    await app.close();
  });

  it('refuses to start with an incomplete environment', async () => {
    await expect(start({})).rejects.toBeInstanceOf(ConfigError);
  });

  it('refuses a plain-http issuer that is not on loopback', async () => {
    await expect(start({ ...env, OIDC_ISSUER: 'http://issuer.example' })).rejects.toBeInstanceOf(
      InsecureIssuerError,
    );
  });
});
