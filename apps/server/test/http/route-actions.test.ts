import { afterEach, describe, expect, it } from 'vitest';
import { closeTestApps, testApp } from '../support/app';
import { useTestDatabase } from '../support/db';
import { filesFixture } from '../modules/files/files-fixture';

describe('start-up check of route actions', () => {
  afterEach(closeTestApps);

  it('refuses to start when a route declares no action', async () => {
    const start = testApp({
      routes: (instance) => {
        instance.get('/t/open', () => ({}));
      },
    });

    await expect(start).rejects.toThrow('GET /t/open');
  });

  it('refuses to start when a route declares an unknown action', async () => {
    const start = testApp({
      routes: (instance) => {
        instance.post('/t/odd', { config: { action: 'made.up' } }, () => ({}));
      },
    });

    await expect(start).rejects.toThrow(/POST \/t\/odd.*made\.up/);
  });

  it('starts with the health routes and a route that names a known action', async () => {
    const app = await testApp({
      routes: (instance) => {
        instance.get('/t/me', { config: { action: 'me.read' } }, () => ({}));
      },
    });

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
  });
});

describe('the files routes', () => {
  const database = useTestDatabase();

  it('are registered, each under an action the matrix knows', async () => {
    const { world } = await filesFixture(database);

    expect(world.app.hasRoute({ method: 'POST', url: '/api/channels/:channelId/uploads' })).toBe(
      true,
    );
    expect(world.app.hasRoute({ method: 'POST', url: '/api/uploads/:uploadId/complete' })).toBe(
      true,
    );
    expect(world.app.hasRoute({ method: 'GET', url: '/api/uploads/:uploadId/download' })).toBe(
      true,
    );
    await world.stop();
  });
});
