import { describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config';
import { InsecureIssuerError } from '../src/modules/identity/adapters/oidc-client';
import { start } from '../src/main';

const env = {
  DATABASE_URL: 'postgres://user:pw@127.0.0.1:1/none',
  OIDC_ISSUER: 'https://issuer.example',
  OIDC_CLIENT_ID: 'chatlab',
  PUBLIC_ORIGIN: 'http://127.0.0.1:15173',
  PORT: '0',
};

describe('start', () => {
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
