import type { FastifyInstance } from 'fastify';

const ONE_YEAR_SECONDS = 31_536_000;

// ADR-017 item 6.
const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  // The callback URL holds the authorisation code, so no referrer may leave the site.
  'referrer-policy': 'no-referrer',
  'strict-transport-security': `max-age=${String(ONE_YEAR_SECONDS)}; includeSubDomains`,
  'cross-origin-opener-policy': 'same-origin',
};

/** Sets the security headers on every response, errors included. */
export function addSecurityHeaders(app: FastifyInstance): void {
  app.addHook('onRequest', (_request, reply, done) => {
    void reply.headers(SECURITY_HEADERS);
    done();
  });
}
