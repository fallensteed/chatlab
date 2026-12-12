import {
  channelMemberAddResponseSchema,
  channelMemberListResponseSchema,
  idSchema,
  pageRequestSchema,
  privateChannelJoinResponseSchema,
  privateChannelListResponseSchema,
} from '@chatlab/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Caller } from '../../servers';
import {
  addChannelMember,
  joinPrivateChannel,
  leaveChannel,
  listChannelMembers,
  listPrivateChannels,
  removeChannelMember,
  type Granted,
} from '../domain/use-cases/channel-members';
import { answering, callerOf } from '../../../http/use-case-routes';
import { routeOptions, type ChannelRouteDependencies } from './route-support';

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const memberParams = z.object({ channelId: idSchema, userId: idSchema });
const channelParams = z.object({ channelId: idSchema });
const serverParams = z.object({ serverId: idSchema });
const joinParams = z.object({ serverId: idSchema, channelId: idSchema });
const MEMBERS_PATH = '/api/channels/:channelId/members';

const statusOf = (granted: Granted<unknown>): number => (granted.created ? CREATED : OK);

function registerMemberReads(app: FastifyInstance, deps: ChannelRouteDependencies): void {
  const { channels } = deps;
  const callerIn = (request: FastifyRequest): Caller => callerOf(request, deps.sessionOf);

  app.get(MEMBERS_PATH, routeOptions(deps, 'channelMember.list'), (request) =>
    answering(async () => {
      const { channelId } = channelParams.parse(request.params);
      const page = pageRequestSchema.parse(request.query);
      const listed = await listChannelMembers(channels, callerIn(request), channelId, page);
      return channelMemberListResponseSchema.parse(listed);
    }),
  );
  app.put(
    `${MEMBERS_PATH}/:userId`,
    routeOptions(deps, 'channelMember.add'),
    (request, reply: FastifyReply) =>
      answering(async () => {
        const { channelId, userId } = memberParams.parse(request.params);
        const granted = await addChannelMember(channels, callerIn(request), channelId, userId);
        return reply
          .status(statusOf(granted))
          .send(channelMemberAddResponseSchema.parse(granted.view));
      }),
  );
}

function registerMemberEnds(app: FastifyInstance, deps: ChannelRouteDependencies): void {
  const { channels } = deps;
  const callerIn = (request: FastifyRequest): Caller => callerOf(request, deps.sessionOf);
  app.delete(`${MEMBERS_PATH}/me`, routeOptions(deps, 'channelMember.leave'), (request, reply) =>
    answering(async () => {
      const { channelId } = channelParams.parse(request.params);
      await leaveChannel(channels, callerIn(request), channelId);
      return reply.status(NO_CONTENT).send();
    }),
  );
  app.delete(
    `${MEMBERS_PATH}/:userId`,
    routeOptions(deps, 'channelMember.remove'),
    (request, reply) =>
      answering(async () => {
        const { channelId, userId } = memberParams.parse(request.params);
        await removeChannelMember(channels, callerIn(request), channelId, userId);
        return reply.status(NO_CONTENT).send();
      }),
  );
}

function registerOversightRoutes(app: FastifyInstance, deps: ChannelRouteDependencies): void {
  const { channels } = deps;
  const callerIn = (request: FastifyRequest): Caller => callerOf(request, deps.sessionOf);
  const path = '/api/servers/:serverId/private-channels';

  app.get(path, routeOptions(deps, 'privateChannel.list'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const page = pageRequestSchema.parse(request.query);
      const listed = await listPrivateChannels(channels, callerIn(request), serverId, page);
      return privateChannelListResponseSchema.parse(listed);
    }),
  );
  app.post(`${path}/:channelId/join`, routeOptions(deps, 'privateChannel.join'), (request, reply) =>
    answering(async () => {
      const { serverId, channelId } = joinParams.parse(request.params);
      const joined = await joinPrivateChannel(channels, callerIn(request), serverId, channelId);
      const view = privateChannelJoinResponseSchema.parse(joined.view);
      return reply.status(statusOf(joined)).send(view);
    }),
  );
}

/** Registers the private-channel member routes of docs/api.md#private-channel-members. */
export function registerChannelMemberRoutes(
  app: FastifyInstance,
  deps: ChannelRouteDependencies,
): void {
  registerMemberReads(app, deps);
  registerMemberEnds(app, deps);
  registerOversightRoutes(app, deps);
}
