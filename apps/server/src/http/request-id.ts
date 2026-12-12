import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

/** Generates every request id; the incoming header is ignored so clients cannot forge ids. */
export function generateRequestId(): string {
  return randomUUID();
}

/** Puts the request id on every response. */
export function addRequestIdHeader(app: FastifyInstance): void {
  app.addHook('onRequest', (request, reply, done) => {
    reply.header('x-request-id', request.id);
    done();
  });
}
