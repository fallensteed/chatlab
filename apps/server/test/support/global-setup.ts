import type { TestProject } from 'vitest/node';
import { applyMigrations } from '../../src/db/migrate';
import { adminDatabaseUrl, ensureAppRole, recreateDatabase, workerDatabaseName } from './db';
import { TEST_WORKERS } from './workers';

/** Ensures the application role, then creates and migrates one database per Vitest worker, once per run (ADR-017 item 9). */
export async function setup(project: TestProject): Promise<void> {
  const adminUrl = adminDatabaseUrl();
  await ensureAppRole(adminUrl); // the grant migration needs it
  for (let poolId = 1; poolId <= TEST_WORKERS; poolId += 1) {
    const url = await recreateDatabase(adminUrl, workerDatabaseName(poolId));
    await applyMigrations(url);
  }
  project.provide('postgresAdminUrl', adminUrl);
}
