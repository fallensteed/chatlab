import type { FastifyServerOptions } from 'fastify';
import type { Writable } from 'node:stream';
import type { Config } from '../config';

const SENSITIVE_FIELDS = ['token', 'secret', 'code', 'state'];

const REDACTED_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  ...SENSITIVE_FIELDS,
  ...SENSITIVE_FIELDS.map((field) => `*.${field}`),
];

/** JSON logger options: path without query string, secrets redacted (ADR-017 item 7). */
export function loggerOptions(
  config: Config,
  stream?: Writable,
): NonNullable<FastifyServerOptions['logger']> & { stream?: Writable } {
  return {
    level: config.logLevel,
    redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
    serializers: {
      req: (request: { method?: string; url?: string }) => ({
        method: request.method ?? '',
        url: (request.url ?? '').split('?')[0] ?? '',
      }),
    },
    ...(stream && { stream }),
  };
}
