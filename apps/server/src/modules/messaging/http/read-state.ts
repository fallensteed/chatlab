import {
  idSchema,
  readStateUpdateRequestSchema,
  readStateUpdateResponseSchema,
} from '@chatlab/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { answering, callerOf } from '../../../http/use-case-routes';
import type { SessionHook, SessionOf } from '../../servers';
import type { MessagingDependencies } from '../domain/ports';
import { updateReadState } from '../domain/use-cases/read-state';

const channelParams = z.object({ channelId: idSchema });

export interface ReadStateRouteDependencies {
  messaging: MessagingDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
}

/** Registers `readState.update` of docs/api.md#channels-messages-read-state. */
export function registerReadStateRoutes(
  app: FastifyInstance,
  deps: ReadStateRouteDependencies,
): void {
  app.put(
    '/api/channels/:channelId/read-state',
    { config: { action: 'readState.update' }, preHandler: deps.requireSession },
    (request) =>
      answering(async () => {
        const { channelId } = channelParams.parse(request.params);
        const body = readStateUpdateRequestSchema.parse(request.body);
        const caller = callerOf(request, deps.sessionOf);
        return readStateUpdateResponseSchema.parse(
          await updateReadState(deps.messaging, caller, channelId, body),
        );
      }),
  );
}
