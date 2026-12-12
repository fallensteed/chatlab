import type { TestProject } from 'vitest/node';
import { applyMigrations } from '../../src/db/migrate';
import { adminDatabaseUrl, recreateDatabase, workerDatabaseName } from './db';
import { TEST_WORKERS } from './workers';

/** Creates and migrates one database per Vitest worker, once per run (ADR-017 item 9). */
export async function setup(project: TestProject): Promise<void> {
  const adminUrl = adminDatabaseUrl();
  for (let poolId = 1; poolId <= TEST_WORKERS; poolId += 1) {
    const url = await recreateDatabase(adminUrl, workerDatabaseName(poolId));
    await applyMigrations(url);
  }
  project.provide('postgresAdminUrl', adminUrl);
}
