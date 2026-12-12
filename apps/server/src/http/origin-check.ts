import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError, sendError } from './errors';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i;

function hasBody(request: FastifyRequest): boolean {
  const length = request.headers['content-length'];
  return (
    (length !== undefined && length !== '0') || request.headers['transfer-encoding'] !== undefined
  );
}

function isJsonOrBodyless(request: FastifyRequest): boolean {
  const contentType = request.headers['content-type'];
  if (contentType !== undefined) return JSON_CONTENT_TYPE.test(contentType);
  return !hasBody(request);
}

/** CSRF defence: state-changing requests need the public Origin and a JSON body (ADR-005). */
export function addOriginCheck(app: FastifyInstance, publicOrigin: string): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!STATE_CHANGING_METHODS.has(request.method)) return;
    if (request.headers.origin === publicOrigin && isJsonOrBodyless(request)) return;
    return sendError(
      request,
      reply,
      new ApiError('ORIGIN_REJECTED', 'Origin or content type rejected'),
    );
  });
}
