import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { Writable } from 'node:stream';
import type { Config } from './config';
import { ApiError, handleError, handleNotFound } from './http/errors';
import { registerHealthRoutes, type DatabasePing } from './http/health';
import { loggerOptions } from './http/logging';
import { addOriginCheck } from './http/origin-check';
import { requireKnownActions } from './http/route-actions';
import { addRequestIdHeader, generateRequestId } from './http/request-id';
import { addSecurityHeaders } from './http/security-headers';
import { registerWebAssets, webNotFoundHandler } from './http/web-assets';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Action id of the route; start-up fails without a known one. */
    action?: string;
  }
}

const AUTH_PATH_PREFIX = '/api/auth/';
const ONE_MINUTE = '1 minute';

export interface AppOptions {
  config: Config;
  ping: DatabasePing;
  /** Where logs go; defaults to stdout. */
  logStream?: Writable;
  /** Registers feature routes before the app starts. */
  routes?: (app: FastifyInstance) => void;
}

/** Builds the HTTP application without listening, so tests can inject requests. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { config } = options;
  const app = Fastify({
    logger: loggerOptions(config, options.logStream),
    genReqId: generateRequestId,
    requestIdHeader: false,
    trustProxy: config.trustProxy,
  });

  addRequestIdHeader(app);
  addSecurityHeaders(app, config.s3 && new URL(config.s3.publicEndpoint).origin);
  addOriginCheck(app, config.publicOrigin);
  await app.register(rateLimit, {
    max: config.authRateLimitPerMinute,
    timeWindow: ONE_MINUTE,
    allowList: (request) => !request.url.startsWith(AUTH_PATH_PREFIX),
    errorResponseBuilder: () => new ApiError('RATE_LIMITED', 'Too many requests'),
  });
  app.setErrorHandler(handleError);
  app.setNotFoundHandler(
    config.webRoot === undefined ? handleNotFound : webNotFoundHandler(config.webRoot),
  );

  requireKnownActions(app);
  registerHealthRoutes(app, options.ping);
  if (config.webRoot !== undefined) registerWebAssets(app, config.webRoot);
  options.routes?.(app);
  await app.ready();
  return app;
}
