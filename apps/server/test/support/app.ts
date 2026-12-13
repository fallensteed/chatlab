import type { FastifyInstance } from 'fastify';
import { Writable } from 'node:stream';
import { buildApp, type AppOptions } from '../../src/app';
import type { Config } from '../../src/config';

export const PUBLIC_ORIGIN = 'http://127.0.0.1:15173';

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    databaseUrl: 'postgres://unused',
    databaseMigrationUrl: 'postgres://unused',
    oidcIssuer: 'https://issuer.example',
    oidcClientId: 'chatlab',
    oidcClientSecret: undefined,
    publicOrigin: PUBLIC_ORIGIN,
    migrateOnStart: true,
    host: '127.0.0.1',
    port: 0,
    webRoot: undefined,
    trustProxy: false,
    authRateLimitPerMinute: 20,
    inviteAcceptRateLimitPerMinute: 10,
    channelWriteRateLimitPerMinute: 20,
    messageSendRateLimitPerMinute: 60,
    realtime: {
      maxReplay: 1000,
      openSocketsPerUser: 10,
      upgradesPerMinute: 30,
      framesPerMinute: 120,
      maxSubscriptions: 1000,
    },
    uploads: {
      maxBytes: 26_214_400,
      allowedTypes: ['image/png', 'application/pdf'],
      inlineTypes: ['image/png'],
      maxPending: 20,
      createRateLimitPerMinute: 30,
    },
    eventRetentionHours: 72,
    s3: undefined,
    appAdmin: { subjects: [] },
    logLevel: 'error',
    ...overrides,
  };
}

/** Collects every log line the app writes. */
export function captureLogs(): { stream: Writable; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(...chunk.toString().split('\n').filter(Boolean));
      done();
    },
  });
  return { stream, lines };
}

const apps: FastifyInstance[] = [];

/** Builds an app that the calling test file closes in `closeTestApps`. */
export async function testApp(options: Partial<AppOptions> = {}): Promise<FastifyInstance> {
  const app = await buildApp({
    config: testConfig(),
    ping: () => Promise.resolve(),
    ...options,
  });
  apps.push(app);
  return app;
}

export async function closeTestApps(): Promise<void> {
  await Promise.all(apps.splice(0).map((app) => app.close()));
}
