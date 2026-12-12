import { afterEach, describe, expect, inject, it } from 'vitest';
import { start } from '../../src/main';
import { databaseUrl, workerAppUrl, workerDatabaseName } from '../support/db';

describe('route registry of the wired app', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(closers.splice(0).map((close) => close()));
  });

  it('starts with every route carrying an action id of the registry and lists the Phase 3 routes', async () => {
    const app = await start({
      OIDC_ISSUER: 'https://issuer.example',
      OIDC_CLIENT_ID: 'chatlab',
      PUBLIC_ORIGIN: 'http://127.0.0.1:15173',
      PORT: '0',
      DATABASE_URL: workerAppUrl(),
      DATABASE_MIGRATION_URL: databaseUrl(
        inject('postgresAdminUrl'),
        workerDatabaseName(process.env['VITEST_POOL_ID'] ?? '1'),
      ),
    });
    closers.push(() => app.close());

    const routes = app.printRoutes({ commonPrefix: false });
    for (const path of [
      '/api/servers',
      '/api/directory',
      '/channel-order',
      '/private-channels',
      '/api/invites/accept',
      '/api/auth/login',
    ]) {
      expect(routes).toContain(path);
    }
  });
});
