import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';

const validEnv = {
  DATABASE_URL: 'postgres://user:hunter2@db/chatlab',
  DATABASE_MIGRATION_URL: 'postgres://owner:owner-secret@db/chatlab',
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

  it('refuses a missing DATABASE_MIGRATION_URL without printing the other URL', () => {
    const env: Record<string, string> = { ...validEnv };
    delete env['DATABASE_MIGRATION_URL'];

    expect(() => loadConfig(env)).toThrow(/DATABASE_MIGRATION_URL/);
    expect(() => loadConfig(env)).not.toThrow(/hunter2/);
  });

  it('keeps the migration URL apart from the application URL', () => {
    const config = loadConfig(validEnv);

    expect(config.databaseMigrationUrl).toBe(validEnv.DATABASE_MIGRATION_URL);
    expect(config.databaseUrl).toBe(validEnv.DATABASE_URL);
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

describe('loadConfig uploads and object store', () => {
  const s3Env = {
    S3_ENDPOINT: 'http://127.0.0.1:19333',
    S3_BUCKET: 'chatlab-dev',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
  };

  it('applies the ADR-020 upload defaults', () => {
    const { uploads } = loadConfig(validEnv);

    expect(uploads.maxBytes).toBe(26214400);
    expect(uploads.inlineTypes).toEqual(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
    expect(uploads.allowedTypes).toEqual([
      'image/png',
      'image/jpeg',
      'image/gif',
      'image/webp',
      'application/pdf',
      'text/plain',
      'application/zip',
    ]);
    expect(uploads.maxPending).toBe(20);
  });

  it('reads the S3 settings and defaults the public endpoint to the endpoint', () => {
    const { s3 } = loadConfig({ ...validEnv, ...s3Env });

    expect(s3).toMatchObject({
      endpoint: 'http://127.0.0.1:19333',
      publicEndpoint: 'http://127.0.0.1:19333',
      bucket: 'chatlab-dev',
    });
  });

  it('refuses S3 settings that lack a bucket or keys', () => {
    expect(() => loadConfig({ ...validEnv, S3_ENDPOINT: s3Env.S3_ENDPOINT })).toThrow(/S3_BUCKET/);
  });

  it.each(['image/svg+xml', 'text/html', 'application/javascript'])(
    'refuses %s as an inline type',
    (type) => {
      expect(() =>
        loadConfig({
          ...validEnv,
          UPLOAD_ALLOWED_TYPES: `image/png,${type}`,
          UPLOAD_INLINE_TYPES: type,
        }),
      ).toThrow(/UPLOAD_INLINE_TYPES/);
    },
  );

  it('refuses an inline type that is not allowed for upload', () => {
    expect(() =>
      loadConfig({
        ...validEnv,
        UPLOAD_ALLOWED_TYPES: 'application/pdf',
        UPLOAD_INLINE_TYPES: 'image/png',
      }),
    ).toThrow(/UPLOAD_INLINE_TYPES/);
  });
});

describe('loadConfig event retention', () => {
  it('keeps channel events for 72 hours unless told otherwise', () => {
    expect(loadConfig(validEnv).eventRetentionHours).toBe(72);
    expect(loadConfig({ ...validEnv, EVENT_RETENTION_HOURS: '24' }).eventRetentionHours).toBe(24);
  });
});

describe('loadConfig production runtime', () => {
  const withoutMigrationUrl = (extra: Record<string, string>): Record<string, string> => {
    const env: Record<string, string> = { ...validEnv, ...extra };
    delete env['DATABASE_MIGRATION_URL'];
    return env;
  };

  it.each([
    { name: 'HOST', pick: (c: ReturnType<typeof loadConfig>) => c.host, value: '0.0.0.0' },
    { name: 'WEB_ROOT', pick: (c: ReturnType<typeof loadConfig>) => c.webRoot, value: '/srv/web' },
  ])('reads $name and leaves it at its default when unset', ({ name, pick, value }) => {
    const defaults = { HOST: '127.0.0.1', WEB_ROOT: undefined };

    expect(pick(loadConfig(validEnv))).toBe(defaults[name as 'HOST' | 'WEB_ROOT']);
    expect(pick(loadConfig({ ...validEnv, [name]: value }))).toBe(value);
  });

  it.each([
    { text: undefined, expected: true },
    { text: 'true', expected: true },
    { text: 'false', expected: false },
  ])('reads MIGRATE_ON_START=$text as $expected', ({ text, expected }) => {
    const extra = text === undefined ? {} : { MIGRATE_ON_START: text };

    expect(loadConfig({ ...validEnv, ...extra }).migrateOnStart).toBe(expected);
  });

  it('requires DATABASE_MIGRATION_URL when migrating on start', () => {
    expect(() => loadConfig(withoutMigrationUrl({}))).toThrow(/DATABASE_MIGRATION_URL/);
  });

  it('does not require DATABASE_MIGRATION_URL when MIGRATE_ON_START is false', () => {
    const config = loadConfig(withoutMigrationUrl({ MIGRATE_ON_START: 'false' }));

    expect(config.migrateOnStart).toBe(false);
    expect(config.databaseMigrationUrl).toBeUndefined();
  });
});
