import type { FastifyInstance } from 'fastify';
import { findAction } from '../modules/servers';

/** Makes route registration throw for a route whose action id is missing or not in the matrix. */
export function requireKnownActions(app: FastifyInstance): void {
  app.addHook('onRoute', (route) => {
    const actionId = route.config?.action;
    if (actionId !== undefined && findAction(actionId)) return;
    const methods = [route.method].flat().join(',');
    const reason =
      actionId === undefined ? 'declares no action' : `declares unknown action "${actionId}"`;
    throw new Error(`Route ${methods} ${route.url} ${reason}`);
  });
}
