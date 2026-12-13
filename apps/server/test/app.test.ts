import { afterEach, describe, expect, it } from 'vitest';
import { errorResponseSchema, healthResponseSchema } from '@chatlab/contracts';
import type { FastifyInstance } from 'fastify';
import { DrizzleQueryError } from 'drizzle-orm';
import { z } from 'zod';
import { ApiError } from '../src/http/errors';
import { captureLogs, closeTestApps, PUBLIC_ORIGIN, testApp, testConfig } from './support/app';

afterEach(closeTestApps);

const JSON_HEADERS = { origin: PUBLIC_ORIGIN, 'content-type': 'application/json' };

describe('health', () => {
  it('healthz is always ok in the shared health shape', async () => {
    const app = await testApp();

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json())).toEqual({ status: 'ok' });
  });

  it('readyz is ok while the database answers', async () => {
    const app = await testApp();

    const response = await app.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(200);
  });

  it('readyz answers 503 UNAVAILABLE when the database ping rejects', async () => {
    const app = await testApp({ ping: () => Promise.reject(new Error('connection refused')) });

    const response = await app.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(503);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('UNAVAILABLE');
    expect(response.body).not.toContain('connection refused');
  });
});

describe('request ids and error envelope', () => {
  it('carries the same request id in the envelope and the header; unknown routes are NOT_FOUND', async () => {
    const app = await testApp();

    const response = await app.inject({ method: 'GET', url: '/nope' });

    const { error } = errorResponseSchema.parse(response.json());
    expect(response.statusCode).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.requestId).toBe(response.headers['x-request-id']);
  });

  it('does not echo a forged incoming x-request-id', async () => {
    const app = await testApp();

    const response = await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { 'x-request-id': 'forged-id' },
    });

    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.headers['x-request-id']).not.toBe('forged-id');
  });

  it('answers VALIDATION_FAILED with details for a schema failure', async () => {
    const app = await testApp({
      routes: (instance) => {
        instance.get('/t/schema', { config: { action: 'me.read' } }, () =>
          z.object({ name: z.string() }).parse({ name: 3 }),
        );
      },
    });

    const response = await app.inject({ method: 'GET', url: '/t/schema' });

    const { error } = errorResponseSchema.parse(response.json());
    expect(response.statusCode).toBe(400);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details?.[0]?.path).toBe('name');
  });

  it('answers VALIDATION_FAILED for malformed JSON', async () => {
    const app = await testApp({
      routes: (instance) => {
        instance.post('/t/json', { config: { action: 'me.read' } }, () => ({}));
      },
    });

    const response = await app.inject({
      method: 'POST',
      url: '/t/json',
      headers: JSON_HEADERS,
      payload: '{broken',
    });

    expect(response.statusCode).toBe(400);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('VALIDATION_FAILED');
  });

  it('keeps a typed ApiError code and hides internals of unexpected throws', async () => {
    const app = await testApp({
      routes: (instance) => {
        instance.get('/t/typed', { config: { action: 'me.read' } }, () => {
          throw new ApiError('FORBIDDEN', 'Not allowed');
        });
        instance.get('/t/boom', { config: { action: 'me.read' } }, () => {
          throw new Error('select * from secrets');
        });
      },
    });

    const typed = await app.inject({ method: 'GET', url: '/t/typed' });
    const boom = await app.inject({ method: 'GET', url: '/t/boom' });

    expect(typed.statusCode).toBe(403);
    expect(errorResponseSchema.parse(boom.json()).error.code).toBe('INTERNAL');
    expect(boom.statusCode).toBe(500);
    expect(boom.body).not.toContain('secrets');
  });
});

describe('logging of unexpected errors', () => {
  it('logs the error name and Postgres code but never the bound params of a failed query', async () => {
    const logs = captureLogs();
    const app = await testApp({
      config: testConfig({ logLevel: 'info' }),
      logStream: logs.stream,
      routes: (instance) => {
        instance.get('/t/db', { config: { action: 'me.read' } }, () => {
          const cause = Object.assign(new Error('Key (body)=(hunter2-chat-body) exists'), {
            code: '23505',
          });
          throw new DrizzleQueryError(
            'insert into message (body) values ($1)',
            ['hunter2-chat-body'],
            cause,
          );
        });
      },
    });

    const response = await app.inject({ method: 'GET', url: '/t/db' });

    const output = logs.lines.join('\n');
    expect(response.statusCode).toBe(500);
    expect(output).toContain('unexpected error');
    expect(output).toContain('DrizzleQueryError');
    expect(output).toContain('23505');
    expect(output).not.toContain('hunter2-chat-body');
    expect(output).not.toContain('insert into message');
  });
});

describe('logging of non-error throws', () => {
  it('logs only the type when something other than an Error is thrown', async () => {
    const logs = captureLogs();
    const app = await testApp({
      config: testConfig({ logLevel: 'info' }),
      logStream: logs.stream,
      routes: (instance) => {
        instance.get('/t/str', { config: { action: 'me.read' } }, () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- proves non-Error throws stay unlogged
          throw 'secret-string';
        });
      },
    });

    const response = await app.inject({ method: 'GET', url: '/t/str' });

    const output = logs.lines.join('\n');
    expect(response.statusCode).toBe(500);
    expect(output).toContain('"errorName":"string"');
    expect(output).not.toContain('secret-string');
  });
});

describe('security headers', () => {
  it('sets the ADR-017 headers on success and on error responses', async () => {
    const app = await testApp();

    const ok = await app.inject({ method: 'GET', url: '/healthz' });
    const missing = await app.inject({ method: 'GET', url: '/nope' });

    for (const response of [ok, missing]) {
      expect(response.headers['content-security-policy']).toContain("default-src 'self'");
      expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(response.headers['content-security-policy']).toContain("form-action 'self'");
      expect(response.headers['content-security-policy']).toContain("script-src 'self'");
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.headers['strict-transport-security']).toBeTruthy();
      expect(response.headers['cross-origin-opener-policy']).toBe('same-origin');
    }
  });

  it('allows blob images and names the object store origin in connect-src', async () => {
    const s3 = {
      endpoint: 'https://seaweed:8333',
      publicEndpoint: 'https://127.0.0.1:19333/some/path',
      region: 'us-east-1',
      bucket: 'b',
      accessKeyId: 'a',
      secretAccessKey: 's',
    };
    const withStore = await testApp({ config: testConfig({ s3 }) });
    const without = await testApp();

    const policy = (await withStore.inject({ method: 'GET', url: '/healthz' })).headers[
      'content-security-policy'
    ];
    const bare = (await without.inject({ method: 'GET', url: '/healthz' })).headers[
      'content-security-policy'
    ];

    expect(policy).toContain("img-src 'self' blob:");
    expect(policy).toContain("connect-src 'self' https://127.0.0.1:19333;");
    expect(bare).toContain("connect-src 'self';");
  });
});

describe('origin check', () => {
  const routes = (instance: FastifyInstance) => {
    instance.post('/t/write', { config: { action: 'me.read' } }, () => ({ ok: true }));
  };

  it.each([
    ['without Origin', { 'content-type': 'application/json' }, '{}'],
    [
      'with a foreign Origin',
      { origin: 'https://evil.example', 'content-type': 'application/json' },
      '{}',
    ],
    ['with a text/plain body', { origin: PUBLIC_ORIGIN, 'content-type': 'text/plain' }, 'hi'],
    ['with a body and no content type', { origin: PUBLIC_ORIGIN }, 'hi'],
  ])('rejects a POST %s with ORIGIN_REJECTED', async (_name, headers, payload) => {
    const app = await testApp({ routes });

    const response = await app.inject({ method: 'POST', url: '/t/write', headers, payload });

    expect(response.statusCode).toBe(403);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('ORIGIN_REJECTED');
  });

  it('accepts a JSON POST and a body-less POST from the public origin, and GET without Origin', async () => {
    const app = await testApp({ routes });

    const withBody = await app.inject({
      method: 'POST',
      url: '/t/write',
      headers: JSON_HEADERS,
      payload: '{}',
    });
    const bare = await app.inject({
      method: 'POST',
      url: '/t/write',
      headers: { origin: PUBLIC_ORIGIN },
    });
    const read = await app.inject({ method: 'GET', url: '/healthz' });

    expect([withBody.statusCode, bare.statusCode, read.statusCode]).toEqual([200, 200, 200]);
  });
});

describe('auth rate limit', () => {
  const routes = (instance: FastifyInstance) => {
    instance.get('/api/auth/login', { config: { action: 'me.read' } }, () => ({}));
  };

  it('answers the 21st auth request in a minute with RATE_LIMITED and Retry-After', async () => {
    const app = await testApp({ routes });

    const statuses: number[] = [];
    let last = await app.inject({ method: 'GET', url: '/api/auth/login' });
    for (let count = 1; count <= 20; count += 1) {
      statuses.push(last.statusCode);
      last = await app.inject({ method: 'GET', url: '/api/auth/login' });
    }

    expect(statuses.every((status) => status === 200)).toBe(true);
    expect(last.statusCode).toBe(429);
    expect(errorResponseSchema.parse(last.json()).error.code).toBe('RATE_LIMITED');
    expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('does not limit other routes and honours the configured limit', async () => {
    const app = await testApp({ routes, config: testConfig({ authRateLimitPerMinute: 1 }) });

    await app.inject({ method: 'GET', url: '/api/auth/login' });
    const second = await app.inject({ method: 'GET', url: '/api/auth/login' });
    const other = await app.inject({ method: 'GET', url: '/healthz' });

    expect(second.statusCode).toBe(429);
    expect(other.statusCode).toBe(200);
  });
});

describe('logging', () => {
  it('logs neither query values nor cookies for the auth callback', async () => {
    const logs = captureLogs();
    const app = await testApp({ config: testConfig({ logLevel: 'info' }), logStream: logs.stream });

    await app.inject({
      method: 'GET',
      url: '/api/auth/callback?code=c0de-secret&state=st4te-secret',
      headers: { cookie: 'chatlab_session=cookie-secret', authorization: 'Bearer bearer-secret' },
    });

    const output = logs.lines.join('\n');
    expect(output).toContain('/api/auth/callback');
    for (const secret of ['c0de-secret', 'st4te-secret', 'cookie-secret', 'bearer-secret']) {
      expect(output).not.toContain(secret);
    }
  });

  it('redacts token, secret, code and state fields in log objects', async () => {
    const logs = captureLogs();
    const app = await testApp({
      config: testConfig({ logLevel: 'info' }),
      logStream: logs.stream,
      routes: (instance) => {
        instance.get('/t/log', { config: { action: 'me.read' } }, (request) => {
          request.log.info(
            { token: 'tok-value', secret: 'sec-value', code: 'cod-value', state: 'sta-value' },
            'fields',
          );
          return {};
        });
      },
    });

    await app.inject({ method: 'GET', url: '/t/log' });

    const output = logs.lines.join('\n');
    expect(output).toContain('fields');
    for (const value of ['tok-value', 'sec-value', 'cod-value', 'sta-value']) {
      expect(output).not.toContain(value);
    }
  });

  it('keeps a logged value holding CR and LF on one line', async () => {
    const logs = captureLogs();
    const app = await testApp({
      config: testConfig({ logLevel: 'info' }),
      logStream: logs.stream,
      routes: (instance) => {
        instance.get('/t/crlf', { config: { action: 'me.read' } }, (request) => {
          request.log.info({ note: 'first\r\nsecond' }, 'crlf-marker');
          return {};
        });
      },
    });

    await app.inject({ method: 'GET', url: '/t/crlf' });

    const marked = logs.lines.filter((line) => line.includes('crlf-marker'));
    expect(marked).toHaveLength(1);
    expect((JSON.parse(marked[0] ?? '{}') as { note: string }).note).toBe('first\r\nsecond');
  });
});
