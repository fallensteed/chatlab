import { afterEach, describe, expect, it } from 'vitest';
import { closeTestApps, testApp } from '../support/app';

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
