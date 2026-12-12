import {
  appServerListResponseSchema,
  appSettingsReadResponseSchema,
  appSettingsUpdateRequestSchema,
  appSettingsUpdateResponseSchema,
  appUserListResponseSchema,
  idSchema,
  pageRequestSchema,
} from '@chatlab/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { answering, callerOf } from '../../../http/use-case-routes';
import type { Caller, SessionHook, SessionOf } from '../../servers';
import { disableServer, deleteServer, enableServer, listServers } from '../domain/app-servers';
import { readSettings, updateSettings } from '../domain/app-settings';
import { disableUser, enableUser, listUsers } from '../domain/app-users';
import type { AdminDependencies } from '../domain/ports';

const NO_CONTENT = 204;
const userParams = z.object({ userId: idSchema });
const serverParams = z.object({ serverId: idSchema });

export interface AdminRouteDependencies {
  admin: AdminDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
}

type Register = (app: FastifyInstance, deps: AdminRouteDependencies) => void;

/** The route options every app route shares: its action id and the session check. */
function optionsOf(deps: AdminRouteDependencies, action: string) {
  return { config: { action }, preHandler: deps.requireSession };
}

/** A route that acts on a user or server named in the path and answers 204. */
function commandRoute<Params>(
  deps: AdminRouteDependencies,
  parse: (params: unknown) => Params,
  run: (admin: AdminDependencies, caller: Caller, params: Params) => Promise<void>,
) {
  return (request: FastifyRequest, reply: FastifyReply) =>
    answering(async () => {
      await run(deps.admin, callerOf(request, deps.sessionOf), parse(request.params));
      return reply.status(NO_CONTENT).send();
    });
}

const registerUsers: Register = (app, deps) => {
  app.get('/api/admin/users', optionsOf(deps, 'app.user.list'), (request) =>
    answering(async () => {
      const page = pageRequestSchema.parse(request.query);
      const caller = callerOf(request, deps.sessionOf);
      return appUserListResponseSchema.parse(await listUsers(deps.admin, caller, page));
    }),
  );
  const parse = (params: unknown) => userParams.parse(params).userId;
  app.post(
    '/api/admin/users/:userId/disable',
    optionsOf(deps, 'app.user.disable'),
    commandRoute(deps, parse, disableUser),
  );
  app.post(
    '/api/admin/users/:userId/enable',
    optionsOf(deps, 'app.user.enable'),
    commandRoute(deps, parse, enableUser),
  );
};

const registerServers: Register = (app, deps) => {
  app.get('/api/admin/servers', optionsOf(deps, 'app.server.list'), (request) =>
    answering(async () => {
      const page = pageRequestSchema.parse(request.query);
      const caller = callerOf(request, deps.sessionOf);
      return appServerListResponseSchema.parse(await listServers(deps.admin, caller, page));
    }),
  );
  const parse = (params: unknown) => serverParams.parse(params).serverId;
  app.post(
    '/api/admin/servers/:serverId/disable',
    optionsOf(deps, 'app.server.disable'),
    commandRoute(deps, parse, disableServer),
  );
  app.post(
    '/api/admin/servers/:serverId/enable',
    optionsOf(deps, 'app.server.enable'),
    commandRoute(deps, parse, enableServer),
  );
  app.delete(
    '/api/admin/servers/:serverId',
    optionsOf(deps, 'app.server.delete'),
    commandRoute(deps, parse, deleteServer),
  );
};

const registerSettings: Register = (app, deps) => {
  app.get('/api/admin/settings', optionsOf(deps, 'app.settings.read'), (request) =>
    answering(async () => {
      const caller = callerOf(request, deps.sessionOf);
      return appSettingsReadResponseSchema.parse(await readSettings(deps.admin, caller));
    }),
  );
  app.patch('/api/admin/settings', optionsOf(deps, 'app.settings.update'), (request) =>
    answering(async () => {
      const body = appSettingsUpdateRequestSchema.parse(request.body);
      const caller = callerOf(request, deps.sessionOf);
      return appSettingsUpdateResponseSchema.parse(await updateSettings(deps.admin, caller, body));
    }),
  );
};

/** Registers the `app.*` routes except the audit list. */
export function registerAdminRoutes(app: FastifyInstance, deps: AdminRouteDependencies): void {
  registerUsers(app, deps);
  registerServers(app, deps);
  registerSettings(app, deps);
}
