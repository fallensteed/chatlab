import type { FastifyInstance } from 'fastify';

const ONE_YEAR_SECONDS = 31_536_000;

// ADR-017 item 6; ADR-020 item 8 adds blob images and the object store's origin for uploads.
function contentSecurityPolicy(objectStoreOrigin: string | undefined): string {
  const connectSources = ["'self'", ...(objectStoreOrigin ? [objectStoreOrigin] : [])];
  return [
    "default-src 'self'",
    "script-src 'self'",
    "form-action 'self'",
    "img-src 'self' blob:",
    `connect-src ${connectSources.join(' ')}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');
}

const STATIC_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  // The callback URL holds the authorisation code, so no referrer may leave the site.
  'referrer-policy': 'no-referrer',
  'strict-transport-security': `max-age=${String(ONE_YEAR_SECONDS)}; includeSubDomains`,
  'cross-origin-opener-policy': 'same-origin',
};

/**
 * Sets the security headers on every response, errors included. `objectStoreOrigin` is
 * where browsers PUT and GET uploads; it joins `connect-src`.
 */
export function addSecurityHeaders(app: FastifyInstance, objectStoreOrigin?: string): void {
  const headers = {
    ...STATIC_HEADERS,
    'content-security-policy': contentSecurityPolicy(objectStoreOrigin),
  };
  app.addHook('onRequest', (_request, reply, done) => {
    void reply.headers(headers);
    done();
  });
}
