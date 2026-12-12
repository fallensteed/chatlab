import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  idSchema,
  inviteAcceptRequestSchema,
  inviteAcceptResponseSchema,
  inviteCreateRequestSchema,
  inviteCreateResponseSchema,
  inviteListResponseSchema,
  memberBanRequestSchema,
  memberListBannedResponseSchema,
  memberListResponseSchema,
  memberUpdateRoleRequestSchema,
  memberUpdateRoleResponseSchema,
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
import type { UserRateLimiter } from '../../../http/user-rate-limit';
import { answering, callerOf } from '../../../http/use-case-routes';
import type { Caller, ServersDependencies } from '../domain/ports';
import {
  listBanned,
  listDirectory,
  listMembers,
  listServers,
} from '../domain/use-cases/browse-servers';
import { acceptInvite, createInvite, listInvites, revokeInvite } from '../domain/use-cases/invites';
import { joinServer } from '../domain/use-cases/join-server';
import { leaveServer } from '../domain/use-cases/leave';
import { banMember } from '../domain/use-cases/ban';
import { removeMember } from '../domain/use-cases/remove';
import { unbanMember } from '../domain/use-cases/unban';
import { updateMemberRole } from '../domain/use-cases/update-role';
import {
  createServer,
  deleteServer,
  readServer,
  updateServer,
} from '../domain/use-cases/manage-server';

const CREATED = 201;
const NO_CONTENT = 204;
const serverParams = z.object({ serverId: idSchema });
const memberParams = serverParams.extend({ userId: idSchema });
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

const registerMemberAdministration: Register = (app, deps) => {
  const { servers } = deps;
  const members = '/api/servers/:serverId/members/:userId';
  app.patch(members, routeOptions(deps, 'member.updateRole'), (request) =>
    answering(async () => {
      const { serverId, userId } = memberParams.parse(request.params);
      const { role } = memberUpdateRoleRequestSchema.parse(request.body);
      const updated = await updateMemberRole(
        servers,
        callerIn(deps, request),
        serverId,
        userId,
        role,
      );
      return memberUpdateRoleResponseSchema.parse(updated);
    }),
  );
  app.delete(members, routeOptions(deps, 'member.remove'), (request, reply) =>
    answering(async () => {
      const { serverId, userId } = memberParams.parse(request.params);
      await removeMember(servers, callerIn(deps, request), serverId, userId);
      return reply.status(NO_CONTENT).send();
    }),
  );
};

const registerBans: Register = (app, deps) => {
  const { servers } = deps;
  const bans = '/api/servers/:serverId/bans';
  app.get(bans, routeOptions(deps, 'member.listBanned'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const page = pageRequestSchema.parse(request.query);
      return memberListBannedResponseSchema.parse(
        await listBanned(servers, callerIn(deps, request), serverId, page),
      );
    }),
  );
  app.put(`${bans}/:userId`, routeOptions(deps, 'member.ban'), (request, reply) =>
    answering(async () => {
      const { serverId, userId } = memberParams.parse(request.params);
      const { reason } = memberBanRequestSchema.parse(request.body ?? {});
      await banMember(servers, callerIn(deps, request), serverId, userId, reason);
      return reply.status(NO_CONTENT).send();
    }),
  );
  app.delete(`${bans}/:userId`, routeOptions(deps, 'member.unban'), (request, reply) =>
    answering(async () => {
      const { serverId, userId } = memberParams.parse(request.params);
      await unbanMember(servers, callerIn(deps, request), serverId, userId);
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
  registerMemberAdministration(app, deps);
  registerBans(app, deps);
  registerInvites(app, deps);
  app.get('/api/servers/:serverId', routeOptions(deps, 'server.read'), (request) =>
    answering(async () => {
      const { serverId } = serverParams.parse(request.params);
      const read = await readServer(deps.servers, callerIn(deps, request), serverId);
      return serverReadResponseSchema.parse(read);
    }),
  );
}
