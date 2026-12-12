import {
  channelCreateRequestSchema,
  channelCreateResponseSchema,
  channelListResponseSchema,
  channelReorderRequestSchema,
  channelUpdateRequestSchema,
  channelUpdateResponseSchema,
  idSchema,
} from '@chatlab/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Caller } from '../../servers';
import {
  createChannel,
  deleteChannel,
  listChannels,
  updateChannel,
} from '../domain/use-cases/manage-channels';
import { reorderChannels } from '../domain/use-cases/reorder-channels';
import { answering, callerOf } from '../../../http/use-case-routes';
import { routeOptions, type ChannelRouteDependencies } from './route-support';

const CREATED = 201;
const NO_CONTENT = 204;
const serverParams = z.object({ serverId: idSchema });
const channelParams = z.object({ channelId: idSchema });

type Register = (app: FastifyInstance, deps: ChannelRouteDependencies) => void;

const registerServerScoped: Register = (app, deps) => {
  const { channels } = deps;
  const callerIn = (request: FastifyRequest): Caller => callerOf(request, deps.sessionOf);
  const channelsPath = '/api/servers/:serverId/channels';

  app.get(channelsPath, routeOptions(deps, 'channel.list'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      return channelListResponseSchema.parse(
        await listChannels(channels, callerIn(request), serverId),
      );
    }),
  );
  app.post(channelsPath, routeOptions(deps, 'channel.create'), (request, reply) =>
    answering(async () => {
      const caller = callerIn(request);
      deps.writeLimiter.hit(caller.userId);
      const { serverId } = serverParams.parse(request.params);
      const body = channelCreateRequestSchema.parse(request.body);
      const created = await createChannel(channels, caller, serverId, body);
      return reply.status(CREATED).send(channelCreateResponseSchema.parse(created));
    }),
  );
  app.put(
    '/api/servers/:serverId/channel-order',
    routeOptions(deps, 'channel.reorder'),
    (request) =>
      answering(async () => {
        const { serverId } = serverParams.parse(request.params);
        const body = channelReorderRequestSchema.parse(request.body);
        const reordered = await reorderChannels(channels, callerIn(request), serverId, body);
        return channelListResponseSchema.parse(reordered);
      }),
  );
};

const registerChannelScoped: Register = (app, deps) => {
  const { channels } = deps;
  const callerIn = (request: FastifyRequest): Caller => callerOf(request, deps.sessionOf);
  app.patch('/api/channels/:channelId', routeOptions(deps, 'channel.update'), (request) =>
    answering(async () => {
      const caller = callerIn(request);
      deps.writeLimiter.hit(caller.userId);
      const { channelId } = channelParams.parse(request.params);
      const body = channelUpdateRequestSchema.parse(request.body);
      const updated = await updateChannel(channels, caller, channelId, body);
      return channelUpdateResponseSchema.parse(updated);
    }),
  );
  app.delete('/api/channels/:channelId', routeOptions(deps, 'channel.delete'), (request, reply) =>
    answering(async () => {
      const { channelId } = channelParams.parse(request.params);
      await deleteChannel(channels, callerIn(request), channelId);
      return reply.status(NO_CONTENT).send();
    }),
  );
};

/** Registers the channel routes of docs/api.md#channels-messages-read-state. */
export function registerChannelRoutes(app: FastifyInstance, deps: ChannelRouteDependencies): void {
  registerServerScoped(app, deps);
  registerChannelScoped(app, deps);
}
