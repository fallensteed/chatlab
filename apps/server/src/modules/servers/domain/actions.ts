// The closed list of action ids. It mirrors docs/permissions.md#matrix row by row.

export type ActionClass = 'public' | 'self' | 'server' | 'channel' | 'app';

export type GuardName =
  | 'creation'
  | 'joinable'
  | 'inviteUsable'
  | 'lastOwner'
  | 'rank'
  | 'creator'
  | 'activeMember'
  | 'author'
  | 'uploader'
  | 'notSelf';

/** One matrix cell: allowed ('yes'), denied ('deny') or allowed when a guard holds. */
export type Cell = 'yes' | 'deny' | GuardName;

/** The six subject columns of the matrix, in document order. */
export interface ActionCells {
  appAdmin: Cell;
  owner: Cell;
  admin: Cell;
  moderator: Cell;
  member: Cell;
  nonMember: Cell;
}

export interface ActionDefinition {
  id: string;
  class: ActionClass;
  cells: ActionCells;
}

const N = 'deny';
const Y = 'yes';

function action(id: string, actionClass: ActionClass, cells: readonly Cell[]): ActionDefinition {
  const [appAdmin = N, owner = N, admin = N, moderator = N, member = N, nonMember = N] = cells;
  return {
    id,
    class: actionClass,
    cells: { appAdmin, owner, admin, moderator, member, nonMember },
  };
}

/** A row where every column reads the same, as for public and self actions. */
function sameForAll(id: string, actionClass: ActionClass, cell: Cell = Y): ActionDefinition {
  return action(id, actionClass, [cell, cell, cell, cell, cell, cell]);
}

/** A server or channel row: the app admin column is always denied, so it is left out. */
function byRole(
  id: string,
  actionClass: 'server' | 'channel',
  owner: Cell,
  admin: Cell,
  moderator: Cell,
  member: Cell,
): ActionDefinition {
  return action(id, actionClass, [N, owner, admin, moderator, member, N]);
}

/** A row that only an app admin may use, optionally behind a guard. */
function appOnly(id: string, guard: Cell = Y): ActionDefinition {
  return action(id, 'app', [guard]);
}

export const ACTIONS: readonly ActionDefinition[] = [
  sameForAll('health.read', 'public'),
  sameForAll('web.read', 'public'),
  sameForAll('auth.login', 'public'),
  sameForAll('auth.callback', 'public'),
  sameForAll('session.revoke', 'self'),
  sameForAll('me.read', 'self'),
  sameForAll('realtime.connect', 'self'),
  sameForAll('server.list', 'self'),
  sameForAll('server.directory', 'self'),
  sameForAll('server.create', 'self', 'creation'),
  sameForAll('server.join', 'self', 'joinable'),
  sameForAll('invite.accept', 'self', 'inviteUsable'),
  byRole('server.read', 'server', Y, Y, Y, Y),
  byRole('server.update', 'server', Y, Y, N, N),
  byRole('server.delete', 'server', Y, N, N, N),
  byRole('member.list', 'server', Y, Y, Y, Y),
  byRole('member.leave', 'server', 'lastOwner', Y, Y, Y),
  byRole('member.updateRole', 'server', 'rank', 'rank', N, N),
  byRole('member.remove', 'server', 'rank', 'rank', 'rank', N),
  byRole('member.ban', 'server', 'rank', 'rank', N, N),
  byRole('member.unban', 'server', Y, Y, N, N),
  byRole('member.listBanned', 'server', Y, Y, N, N),
  byRole('invite.list', 'server', Y, Y, Y, N),
  byRole('invite.create', 'server', Y, Y, Y, N),
  byRole('invite.revoke', 'server', Y, Y, 'creator', N),
  byRole('channel.list', 'server', Y, Y, Y, Y),
  byRole('channel.create', 'server', Y, Y, N, N),
  byRole('channel.reorder', 'server', Y, Y, N, N),
  byRole('privateChannel.list', 'server', Y, N, N, N),
  byRole('privateChannel.join', 'server', Y, N, N, N),
  byRole('channel.read', 'channel', Y, Y, Y, Y),
  byRole('channel.update', 'channel', Y, Y, N, N),
  byRole('channel.delete', 'channel', Y, Y, N, N),
  byRole('channelMember.list', 'channel', Y, Y, Y, Y),
  byRole(
    'channelMember.add',
    'channel',
    'activeMember',
    'activeMember',
    'activeMember',
    'activeMember',
  ),
  byRole('channelMember.remove', 'channel', 'rank', 'rank', 'rank', N),
  byRole('channelMember.leave', 'channel', Y, Y, Y, Y),
  byRole('message.send', 'channel', Y, Y, Y, Y),
  byRole('message.editOwn', 'channel', 'author', 'author', 'author', 'author'),
  byRole('message.delete', 'channel', Y, Y, Y, 'author'),
  byRole('readState.update', 'channel', Y, Y, Y, Y),
  byRole('upload.create', 'channel', Y, Y, Y, Y),
  byRole('upload.complete', 'channel', 'uploader', 'uploader', 'uploader', 'uploader'),
  byRole('upload.read', 'channel', Y, Y, Y, Y),
  byRole('audit.listServer', 'server', Y, Y, N, N),
  appOnly('app.user.list'),
  appOnly('app.user.disable', 'notSelf'),
  appOnly('app.user.enable'),
  appOnly('app.server.list'),
  appOnly('app.server.disable'),
  appOnly('app.server.enable'),
  appOnly('app.server.delete'),
  appOnly('app.settings.read'),
  appOnly('app.settings.update'),
  appOnly('app.audit.list'),
];

const ACTIONS_BY_ID = new Map(ACTIONS.map((definition) => [definition.id, definition]));

/** Finds an action by id, or undefined when the id is not in the closed list. */
export function findAction(id: string): ActionDefinition | undefined {
  return ACTIONS_BY_ID.get(id);
}
