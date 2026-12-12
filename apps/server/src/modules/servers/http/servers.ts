import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  idSchema,
  inviteAcceptRequestSchema,
  inviteAcceptResponseSchema,
  inviteCreateRequestSchema,
  inviteCreateResponseSchema,
  inviteListResponseSchema,
  memberListResponseSchema,
  pageRequestSchema,
  serverCreateRequestSchema,
  serverCreateResponseSchema,
  serverDirectoryResponseSchema,
  serverJoinResponseSchema,
  serverListResponseSchema,
  serverReadResponseSchema,
  serverUpdateRequestSchema,
  serverUpdateResponseSchema,
} from '@chatlab/contracts';
import { z } from 'zod';
import { ApiError } from '../../../http/errors';
import type { UserRateLimiter } from '../../../http/user-rate-limit';
import { ServerRuleError } from '../domain/errors';
import type { Caller, ServersDependencies } from '../domain/ports';
import { listDirectory, listMembers, listServers } from '../domain/use-cases/browse-servers';
import { acceptInvite, createInvite, listInvites, revokeInvite } from '../domain/use-cases/invites';
import { joinServer } from '../domain/use-cases/join-server';
import { leaveServer } from '../domain/use-cases/leave';
import {
  createServer,
  deleteServer,
  readServer,
  updateServer,
} from '../domain/use-cases/manage-server';

const CREATED = 201;
const NO_CONTENT = 204;
const serverParams = z.object({ serverId: idSchema });
const inviteParams = serverParams.extend({ inviteId: idSchema });

/** The session hook as the identity module provides it; it sets `request.session`. */
export type SessionHook = (request: FastifyRequest) => Promise<void>;
export type SessionOf = (request: FastifyRequest) => {
  id: string;
  user: { id: string; displayName: string; isAppAdmin: boolean; status: 'active' | 'disabled' };
};

export interface ServerRouteDependencies {
  servers: ServersDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  inviteAcceptLimiter: UserRateLimiter;
}

function callerOf(request: FastifyRequest, sessionOf: SessionOf): Caller {
  const { user } = sessionOf(request);
  return {
    userId: user.id,
    displayName: user.displayName,
    userStatus: user.status,
    isAppAdmin: user.isAppAdmin,
    requestId: request.id,
  };
}

/** Runs a use case and turns its expected refusals into the documented error envelope. */
async function answering<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ServerRuleError) throw new ApiError(error.code, error.message);
    throw error;
  }
}

type Register = (app: FastifyInstance, deps: ServerRouteDependencies) => void;

const routeOptions = (deps: ServerRouteDependencies, action: string) => ({
  config: { action },
  preHandler: deps.requireSession,
});
const callerIn = (deps: ServerRouteDependencies, request: FastifyRequest): Caller =>
  callerOf(request, deps.sessionOf);

const registerLists: Register = (app, deps) => {
  const { servers } = deps;
  app.get('/api/servers', routeOptions(deps, 'server.list'), (request) =>
    answering(async () =>
      serverListResponseSchema.parse(
        await listServers(servers, callerIn(deps, request), pageRequestSchema.parse(request.query)),
      ),
    ),
  );
  app.get('/api/directory', routeOptions(deps, 'server.directory'), (request) =>
    answering(async () =>
      serverDirectoryResponseSchema.parse(
        await listDirectory(
          servers,
          callerIn(deps, request),
          pageRequestSchema.parse(request.query),
        ),
      ),
    ),
  );
  app.get('/api/servers/:serverId/members', routeOptions(deps, 'member.list'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const page = pageRequestSchema.parse(request.query);
      return memberListResponseSchema.parse(
        await listMembers(servers, callerIn(deps, request), serverId, page),
      );
    }),
  );
};

const registerWrites: Register = (app, deps) => {
  const { servers } = deps;
  app.post('/api/servers', routeOptions(deps, 'server.create'), (request, reply) =>
    answering(async () => {
      const body = serverCreateRequestSchema.parse(request.body);
      const created = await createServer(servers, callerIn(deps, request), body);
      return reply.status(CREATED).send(serverCreateResponseSchema.parse(created));
    }),
  );
  app.patch('/api/servers/:serverId', routeOptions(deps, 'server.update'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const body = serverUpdateRequestSchema.parse(request.body);
      const updated = await updateServer(servers, callerIn(deps, request), serverId, body);
      return serverUpdateResponseSchema.parse(updated);
    }),
  );
  app.delete('/api/servers/:serverId', routeOptions(deps, 'server.delete'), (request, reply) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      await deleteServer(servers, callerIn(deps, request), serverId);
      return reply.status(NO_CONTENT).send();
    }),
  );
  app.post('/api/servers/:serverId/join', routeOptions(deps, 'server.join'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const joined = await joinServer(servers, callerIn(deps, request), serverId);
      return serverJoinResponseSchema.parse(joined);
    }),
  );
};

const registerMembership: Register = (app, deps) => {
  const { servers } = deps;
  app.delete(
    '/api/servers/:serverId/members/me',
    routeOptions(deps, 'member.leave'),
    (request, reply) =>
      answering(async () => {
        const { serverId } = serverParams.parse(request.params);
        await leaveServer(servers, callerIn(deps, request), serverId);
        return reply.status(NO_CONTENT).send();
      }),
  );
};

const registerInvites: Register = (app, deps) => {
  const { servers } = deps;
  const inviteRoutes = '/api/servers/:serverId/invites';
  app.get(inviteRoutes, routeOptions(deps, 'invite.list'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const page = pageRequestSchema.parse(request.query);
      return inviteListResponseSchema.parse(
        await listInvites(servers, callerIn(deps, request), serverId, page),
      );
    }),
  );
  app.post(inviteRoutes, routeOptions(deps, 'invite.create'), (request, reply) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const body = inviteCreateRequestSchema.parse(request.body);
      const created = await createInvite(servers, callerIn(deps, request), serverId, body);
      return reply.status(CREATED).send(inviteCreateResponseSchema.parse(created));
    }),
  );
  app.delete(`${inviteRoutes}/:inviteId`, routeOptions(deps, 'invite.revoke'), (request, reply) =>
    answering(async () => {
      const { serverId, inviteId } = inviteParams.parse(request.params);
      await revokeInvite(servers, callerIn(deps, request), serverId, inviteId);
      return reply.status(NO_CONTENT).send();
    }),
  );
  app.post('/api/invites/accept', routeOptions(deps, 'invite.accept'), (request) =>
    answering(async () => {
      const caller = callerIn(deps, request);
      deps.inviteAcceptLimiter.hit(caller.userId);
      const body = inviteAcceptRequestSchema.parse(request.body);
      return inviteAcceptResponseSchema.parse(await acceptInvite(servers, caller, body));
    }),
  );
};

/** Registers the server routes of docs/api.md#self and #server-and-members. */
export function registerServerRoutes(app: FastifyInstance, deps: ServerRouteDependencies): void {
  registerLists(app, deps);
  registerWrites(app, deps);
  registerMembership(app, deps);
  registerInvites(app, deps);
  app.get('/api/servers/:serverId', routeOptions(deps, 'server.read'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const read = await readServer(deps.servers, callerIn(deps, request), serverId);
      return serverReadResponseSchema.parse(read);
    }),
  );
}
