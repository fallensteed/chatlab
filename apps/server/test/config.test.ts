import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';

const validEnv = {
  DATABASE_URL: 'postgres://user:hunter2@db/chatlab',
  OIDC_ISSUER: 'https://issuer.example',
  OIDC_CLIENT_ID: 'chatlab',
  OIDC_CLIENT_SECRET: 'top-secret-value',
  PUBLIC_ORIGIN: 'http://127.0.0.1:15173',
};

describe('loadConfig', () => {
  it('reads a complete environment and applies defaults', () => {
    const config = loadConfig(validEnv);

    expect(config.oidcIssuer).toBe('https://issuer.example');
    expect(config.port).toBe(13000);
    expect(config.trustProxy).toBe(false);
    expect(config.authRateLimitPerMinute).toBe(20);
    expect(config.inviteAcceptRateLimitPerMinute).toBe(10);
    expect(config.channelWriteRateLimitPerMinute).toBe(20);
  });

  it('reads app-admin subjects and the admin claim', () => {
    const config = loadConfig({
      ...validEnv,
      APP_ADMIN_SUBJECTS: ' sub-1, sub-2 ,',
      APP_ADMIN_CLAIM: 'groups',
      APP_ADMIN_CLAIM_VALUE: 'chatlab-admins',
    });

    expect(config.appAdmin).toEqual({
      subjects: ['sub-1', 'sub-2'],
      claim: 'groups',
      value: 'chatlab-admins',
    });
  });

  it('grants app-admin to nobody by default', () => {
    expect(loadConfig(validEnv).appAdmin).toEqual({ subjects: [] });
  });

  it('refuses a missing OIDC issuer and does not print secret values', () => {
    const env: Record<string, string> = { ...validEnv };
    delete env['OIDC_ISSUER'];

    const failure = (() => {
      try {
        loadConfig(env);
      } catch (error) {
        return error;
      }
    })();

    expect(failure).toBeInstanceOf(ConfigError);
    const message = (failure as ConfigError).message;
    expect(message).toContain('OIDC_ISSUER');
    expect(message).not.toContain('top-secret-value');
    expect(message).not.toContain('hunter2');
  });

  it('names an invalid variable without echoing its value', () => {
    expect(() => loadConfig({ ...validEnv, PORT: 'not-a-port' })).toThrow(/PORT/);
    expect(() => loadConfig({ ...validEnv, PORT: 'not-a-port' })).not.toThrow(/not-a-port/);
  });

  it('parses TRUST_PROXY and the auth rate limit', () => {
    const config = loadConfig({
      ...validEnv,
      TRUST_PROXY: 'true',
      AUTH_RATE_LIMIT_PER_MINUTE: '5',
      INVITE_ACCEPT_RATE_LIMIT_PER_MINUTE: '3',
      CHANNEL_WRITE_RATE_LIMIT_PER_MINUTE: '7',
      MESSAGE_SEND_RATE_LIMIT_PER_MINUTE: '9',
    });

    expect(config.trustProxy).toBe(true);
    expect(config.authRateLimitPerMinute).toBe(5);
    expect(config.inviteAcceptRateLimitPerMinute).toBe(3);
    expect(config.channelWriteRateLimitPerMinute).toBe(7);
    expect(config.messageSendRateLimitPerMinute).toBe(9);
  });

  it('limits message sends to 60 per minute unless configured', () => {
    expect(loadConfig(validEnv).messageSendRateLimitPerMinute).toBe(60);
  });
});
