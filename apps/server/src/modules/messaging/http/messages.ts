import {
  messageEditRequestSchema,
  messageEditResponseSchema,
  messageListRequestSchema,
  messageListResponseSchema,
  messageSendRequestSchema,
  messageSendResponseSchema,
  idSchema,
} from '@chatlab/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { answering, callerOf } from '../../../http/use-case-routes';
import type { UserRateLimiter } from '../../../http/user-rate-limit';
import type { SessionHook, SessionOf } from '../../servers';
import type { MessagingDependencies } from '../domain/ports';
import { deleteMessage } from '../domain/use-cases/delete';
import { editMessage } from '../domain/use-cases/edit';
import { listHistory } from '../domain/use-cases/history';
import { sendMessage } from '../domain/use-cases/send';

const CREATED = 201;
const OK = 200;
const NO_CONTENT = 204;
const channelParams = z.object({ channelId: idSchema });
const messageParams = z.object({ messageId: idSchema });

type Register = (app: FastifyInstance, deps: MessageRouteDependencies) => void;

export interface MessageRouteDependencies {
  messaging: MessagingDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  sendLimiter: UserRateLimiter;
}

const routeOptions = (deps: MessageRouteDependencies, action: string) => ({
  config: { action },
  preHandler: deps.requireSession,
});

const registerChannelScoped: Register = (app, deps) => {
  const { messaging } = deps;
  const messagesPath = '/api/channels/:channelId/messages';
  app.get(messagesPath, routeOptions(deps, 'channel.read'), (request) =>
    answering(async () => {
      const { channelId } = channelParams.parse(request.params);
      const page = messageListRequestSchema.parse(request.query);
      const caller = callerOf(request, deps.sessionOf);
      return messageListResponseSchema.parse(await listHistory(messaging, caller, channelId, page));
    }),
  );
  app.post(messagesPath, routeOptions(deps, 'message.send'), (request, reply) =>
    answering(async () => {
      const caller = callerOf(request, deps.sessionOf);
      deps.sendLimiter.hit(caller.userId);
      const { channelId } = channelParams.parse(request.params);
      const body = messageSendRequestSchema.parse(request.body);
      const sent = await sendMessage(messaging, caller, channelId, body);
      return reply
        .status(sent.isNew ? CREATED : OK)
        .send(messageSendResponseSchema.parse(sent.message));
    }),
  );
};

const registerMessageScoped: Register = (app, deps) => {
  const { messaging } = deps;
  app.patch('/api/messages/:messageId', routeOptions(deps, 'message.editOwn'), (request) =>
    answering(async () => {
      const { messageId } = messageParams.parse(request.params);
      const body = messageEditRequestSchema.parse(request.body);
      const caller = callerOf(request, deps.sessionOf);
      return messageEditResponseSchema.parse(await editMessage(messaging, caller, messageId, body));
    }),
  );
  app.delete('/api/messages/:messageId', routeOptions(deps, 'message.delete'), (request, reply) =>
    answering(async () => {
      const { messageId } = messageParams.parse(request.params);
      await deleteMessage(messaging, callerOf(request, deps.sessionOf), messageId);
      return reply.status(NO_CONTENT).send();
    }),
  );
};

/** Registers the message routes of docs/api.md#channels-messages-read-state. */
export function registerMessageRoutes(app: FastifyInstance, deps: MessageRouteDependencies): void {
  registerChannelScoped(app, deps);
  registerMessageScoped(app, deps);
}
