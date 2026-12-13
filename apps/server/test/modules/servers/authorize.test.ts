import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  authorize,
  type ActionClass,
  type Decision,
  type Facts,
  type GuardFacts,
  type MemberRole,
  type Subject,
} from '../../../src/modules/servers';

// The expected matrix, copied by hand from docs/permissions.md#matrix.
// Columns: AA OW AD MO ME NM. "-" denies; any other word is a guard (or "yes").
const EXPECTED_MATRIX = `
health.read public yes yes yes yes yes yes
web.read public yes yes yes yes yes yes
auth.login public yes yes yes yes yes yes
auth.callback public yes yes yes yes yes yes
session.revoke self yes yes yes yes yes yes
me.read self yes yes yes yes yes yes
realtime.connect self yes yes yes yes yes yes
server.list self yes yes yes yes yes yes
server.directory self yes yes yes yes yes yes
server.create self creation creation creation creation creation creation
server.join self joinable joinable joinable joinable joinable joinable
invite.accept self inviteUsable inviteUsable inviteUsable inviteUsable inviteUsable inviteUsable
server.read server - yes yes yes yes -
server.update server - yes yes - - -
server.delete server - yes - - - -
member.list server - yes yes yes yes -
member.leave server - lastOwner yes yes yes -
member.updateRole server - rank rank - - -
member.remove server - rank rank rank - -
member.ban server - rank rank - - -
member.unban server - yes yes - - -
member.listBanned server - yes yes - - -
invite.list server - yes yes yes - -
invite.create server - yes yes yes - -
invite.revoke server - yes yes creator - -
channel.list server - yes yes yes yes -
channel.create server - yes yes - - -
channel.reorder server - yes yes - - -
privateChannel.list server - yes - - - -
privateChannel.join server - yes - - - -
channel.read channel - yes yes yes yes -
channel.update channel - yes yes - - -
channel.delete channel - yes yes - - -
channelMember.list channel - yes yes yes yes -
channelMember.add channel - activeMember activeMember activeMember activeMember -
channelMember.remove channel - rank rank rank - -
channelMember.leave channel - yes yes yes yes -
message.send channel - yes yes yes yes -
message.editOwn channel - author author author author -
message.delete channel - yes yes yes author -
readState.update channel - yes yes yes yes -
upload.create channel - yes yes yes yes -
upload.complete channel - uploader uploader uploader uploader -
upload.read channel - yes yes yes yes -
audit.listServer server - yes yes - - -
app.user.list app yes - - - - -
app.user.disable app notSelf - - - - -
app.user.enable app yes - - - - -
app.server.list app yes - - - - -
app.server.disable app yes - - - - -
app.server.enable app yes - - - - -
app.server.delete app yes - - - - -
app.settings.read app yes - - - - -
app.settings.update app yes - - - - -
app.audit.list app yes - - - - -
`;

const COLUMNS = ['appAdmin', 'owner', 'admin', 'moderator', 'member', 'nonMember'] as const;
type Column = (typeof COLUMNS)[number];

const expectedRows = EXPECTED_MATRIX.trim()
  .split('\n')
  .map((line) => {
    const [id = '', actionClass = '', ...cells] = line.split(' ');
    return { id, actionClass: actionClass as ActionClass, cells };
  });

const ALLOW: Decision = { allowed: true };
const deny = (code: Extract<Decision, { allowed: false }>['code']): Decision => ({
  allowed: false,
  code,
});

const user = (overrides: Partial<Subject> = {}): Subject => ({
  sessionState: 'active',
  userStatus: 'active',
  isAppAdmin: false,
  ...overrides,
});

const activeServer = { deleted: false, status: 'active', visibility: 'public' } as const;
const publicChannel = { deleted: false, visibility: 'public', callerIsMember: false } as const;
const joinedPrivateChannel = {
  deleted: false,
  visibility: 'private',
  callerIsMember: true,
} as const;

/** Facts in which every guard holds, for a caller in the given column. */
function factsFor(column: Column, actionClass: ActionClass): Facts {
  const membership =
    column === 'appAdmin' || column === 'nonMember'
      ? undefined
      : ({ role: column, state: 'active' } as const);
  return {
    ...(actionClass === 'server' || actionClass === 'channel' || actionClass === 'self'
      ? { server: activeServer }
      : {}),
    ...(membership ? { membership } : {}),
    ...(actionClass === 'channel' ? { channel: joinedPrivateChannel } : {}),
    guards: {
      targetRole: 'member',
      newRole: 'member',
      callerIsAuthor: true,
      callerIsUploader: true,
      callerIsCreator: true,
      targetIsActiveMember: true,
      activeOwnerCount: 2,
      targetIsCaller: false,
      creationPolicy: 'everyone',
      inviteUsable: true,
    },
  };
}

function expectedDecision(actionClass: ActionClass, column: Column, cell: string): Decision {
  if (actionClass === 'public' || actionClass === 'self') return ALLOW;
  if (cell !== '-') return ALLOW;
  if (actionClass === 'app') return deny('FORBIDDEN');
  if (column === 'appAdmin' || column === 'nonMember') return deny('NOT_FOUND');
  return deny('FORBIDDEN');
}

describe('authorize: the matrix', () => {
  it('lists exactly the actions of the matrix, with the documented class', () => {
    expect(ACTIONS.map((action) => [action.id, action.class])).toEqual(
      expectedRows.map((row) => [row.id, row.actionClass]),
    );
  });

  it.each(
    expectedRows.flatMap((row) =>
      COLUMNS.map((column, index) => ({
        id: row.id,
        actionClass: row.actionClass,
        column,
        cell: row.cells[index] ?? '-',
      })),
    ),
  )('$id for $column (cell $cell)', ({ id, actionClass, column, cell }) => {
    const subject = user({ isAppAdmin: column === 'appAdmin' });

    const decision = authorize(subject, id, factsFor(column, actionClass));

    expect(decision).toEqual(expectedDecision(actionClass, column, cell));
  });
});

describe('authorize: guards', () => {
  const asRole = (role: MemberRole, guards: GuardFacts, channel = joinedPrivateChannel): Facts => ({
    server: activeServer,
    membership: { role, state: 'active' },
    channel,
    guards,
  });

  const rankCases: Array<{
    name: string;
    action: string;
    role: MemberRole;
    guards: NonNullable<Facts['guards']>;
    expected: Decision;
  }> = [
    {
      name: 'admin removes a member',
      action: 'member.remove',
      role: 'admin',
      guards: { targetRole: 'member' },
      expected: ALLOW,
    },
    {
      name: 'admin cannot remove an admin',
      action: 'member.remove',
      role: 'admin',
      guards: { targetRole: 'admin' },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'owner removes another owner',
      action: 'member.remove',
      role: 'owner',
      guards: { targetRole: 'owner' },
      expected: ALLOW,
    },
    {
      name: 'owner cannot remove self',
      action: 'member.remove',
      role: 'owner',
      guards: { targetRole: 'member', targetIsCaller: true },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'admin promotes a member to moderator',
      action: 'member.updateRole',
      role: 'admin',
      guards: { targetRole: 'member', newRole: 'moderator' },
      expected: ALLOW,
    },
    {
      name: 'admin cannot grant admin',
      action: 'member.updateRole',
      role: 'admin',
      guards: { targetRole: 'member', newRole: 'admin' },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'owner grants owner',
      action: 'member.updateRole',
      role: 'owner',
      guards: { targetRole: 'member', newRole: 'owner' },
      expected: ALLOW,
    },
    {
      name: 'role change without a new role is refused',
      action: 'member.updateRole',
      role: 'owner',
      guards: { targetRole: 'member' },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'moderator removes a channel member',
      action: 'channelMember.remove',
      role: 'moderator',
      guards: { targetRole: 'member' },
      expected: ALLOW,
    },
    {
      name: 'moderator cannot remove a moderator',
      action: 'channelMember.remove',
      role: 'moderator',
      guards: { targetRole: 'moderator' },
      expected: deny('FORBIDDEN'),
    },
  ];

  it.each(rankCases)('rank: $name', ({ action, role, guards, expected }) => {
    const facts = asRole(role, { targetIsCaller: false, ...guards });

    expect(authorize(user(), action, facts)).toEqual(expected);
  });

  const simpleCases: Array<{
    name: string;
    action: string;
    role: MemberRole;
    guards: NonNullable<Facts['guards']>;
    expected: Decision;
  }> = [
    {
      name: 'lastOwner allows an owner when another owner exists',
      action: 'member.leave',
      role: 'owner',
      guards: { activeOwnerCount: 2 },
      expected: ALLOW,
    },
    {
      name: 'lastOwner refuses the only owner',
      action: 'member.leave',
      role: 'owner',
      guards: { activeOwnerCount: 1 },
      expected: deny('LAST_OWNER'),
    },
    {
      name: 'creator allows the invite creator',
      action: 'invite.revoke',
      role: 'moderator',
      guards: { callerIsCreator: true },
      expected: ALLOW,
    },
    {
      name: 'creator refuses another moderator',
      action: 'invite.revoke',
      role: 'moderator',
      guards: { callerIsCreator: false },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'activeMember allows an active target',
      action: 'channelMember.add',
      role: 'member',
      guards: { targetIsActiveMember: true },
      expected: ALLOW,
    },
    {
      name: 'activeMember refuses an outsider with NOT_FOUND',
      action: 'channelMember.add',
      role: 'member',
      guards: { targetIsActiveMember: false },
      expected: deny('NOT_FOUND'),
    },
    {
      name: 'author allows the author',
      action: 'message.editOwn',
      role: 'owner',
      guards: { callerIsAuthor: true },
      expected: ALLOW,
    },
    {
      name: 'author refuses another user',
      action: 'message.editOwn',
      role: 'owner',
      guards: { callerIsAuthor: false },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'uploader allows the uploader',
      action: 'upload.complete',
      role: 'member',
      guards: { callerIsUploader: true },
      expected: ALLOW,
    },
    {
      name: 'uploader refuses another user',
      action: 'upload.complete',
      role: 'member',
      guards: { callerIsUploader: false },
      expected: deny('FORBIDDEN'),
    },
    {
      name: 'author lets a moderator delete any message',
      action: 'message.delete',
      role: 'moderator',
      guards: { callerIsAuthor: false },
      expected: ALLOW,
    },
    {
      name: 'author stops a member deleting another message',
      action: 'message.delete',
      role: 'member',
      guards: { callerIsAuthor: false },
      expected: deny('FORBIDDEN'),
    },
  ];

  it.each(simpleCases)('$name', ({ action, role, guards, expected }) => {
    expect(authorize(user(), action, asRole(role, guards))).toEqual(expected);
  });

  const appCases = [
    { name: 'notSelf allows disabling another user', targetIsCaller: false, expected: ALLOW },
    {
      name: 'notSelf refuses disabling oneself',
      targetIsCaller: true,
      expected: deny('FORBIDDEN'),
    },
  ];

  it.each(appCases)('$name', ({ targetIsCaller, expected }) => {
    const decision = authorize(user({ isAppAdmin: true }), 'app.user.disable', {
      guards: { targetIsCaller },
    });

    expect(decision).toEqual(expected);
  });

  const creationCases = [
    { name: 'creation allows everyone', policy: 'everyone', isAppAdmin: false, expected: ALLOW },
    {
      name: 'creation allows an app admin under app_admins',
      policy: 'app_admins',
      isAppAdmin: true,
      expected: ALLOW,
    },
    {
      name: 'creation refuses others under app_admins',
      policy: 'app_admins',
      isAppAdmin: false,
      expected: deny('FORBIDDEN'),
    },
  ] as const;

  it.each(creationCases)('$name', ({ policy, isAppAdmin, expected }) => {
    const decision = authorize(user({ isAppAdmin }), 'server.create', {
      guards: { creationPolicy: policy },
    });

    expect(decision).toEqual(expected);
  });

  const joinCases: Array<{ name: string; facts: Facts; expected: Decision }> = [
    {
      name: 'joinable allows a public server without membership',
      facts: { server: activeServer },
      expected: ALLOW,
    },
    {
      name: 'joinable allows a left member',
      facts: { server: activeServer, membership: { role: 'member', state: 'left' } },
      expected: ALLOW,
    },
    {
      name: 'joinable allows an already active member',
      facts: { server: activeServer, membership: { role: 'member', state: 'active' } },
      expected: ALLOW,
    },
    {
      name: 'joinable hides an invite-only server',
      facts: { server: { ...activeServer, visibility: 'invite_only' } },
      expected: deny('NOT_FOUND'),
    },
    { name: 'joinable hides a missing server', facts: {}, expected: deny('NOT_FOUND') },
    {
      name: 'joinable hides a deleted server',
      facts: { server: { ...activeServer, deleted: true } },
      expected: deny('NOT_FOUND'),
    },
    {
      name: 'joinable hides a disabled server',
      facts: { server: { ...activeServer, status: 'disabled' } },
      expected: deny('NOT_FOUND'),
    },
    {
      name: 'joinable refuses a banned member',
      facts: { server: activeServer, membership: { role: 'member', state: 'banned' } },
      expected: deny('BANNED'),
    },
  ];

  it.each(joinCases)('$name', ({ facts, expected }) => {
    expect(authorize(user(), 'server.join', facts)).toEqual(expected);
  });

  const inviteCases: Array<{ name: string; facts: Facts; expected: Decision }> = [
    {
      name: 'inviteUsable allows a usable invite',
      facts: { guards: { inviteUsable: true } },
      expected: ALLOW,
    },
    {
      name: 'inviteUsable refuses an unusable invite',
      facts: { guards: { inviteUsable: false } },
      expected: deny('INVITE_INVALID'),
    },
    {
      name: 'inviteUsable refuses a banned caller',
      facts: { guards: { inviteUsable: true }, membership: { role: 'member', state: 'banned' } },
      expected: deny('BANNED'),
    },
  ];

  it.each(inviteCases)('$name', ({ facts, expected }) => {
    expect(authorize(user(), 'invite.accept', facts)).toEqual(expected);
  });
});

describe('authorize: resolution order', () => {
  const member = { role: 'member', state: 'active' } as const;
  const facts: Facts = { server: activeServer, membership: member, channel: publicChannel };

  it('denies an unknown action as FORBIDDEN before looking at the session', () => {
    const decision = authorize(user({ sessionState: 'none' }), 'nope.read', facts);

    expect(decision).toEqual(deny('FORBIDDEN'));
  });

  it('allows a public action without a session', () => {
    expect(authorize(user({ sessionState: 'none' }), 'health.read', {})).toEqual(ALLOW);
  });

  it.each(['none', 'expired', 'revoked'] as const)(
    'denies a %s session as UNAUTHENTICATED',
    (sessionState) => {
      expect(authorize(user({ sessionState }), 'server.read', facts)).toEqual(
        deny('UNAUTHENTICATED'),
      );
    },
  );

  it('denies a disabled user as USER_DISABLED before the app-admin check', () => {
    const subject = user({ userStatus: 'disabled', isAppAdmin: true });

    expect(authorize(subject, 'app.user.list', {})).toEqual(deny('USER_DISABLED'));
  });

  it('denies an app action to a user who is not app admin', () => {
    expect(authorize(user(), 'app.user.list', {})).toEqual(deny('FORBIDDEN'));
  });

  it('lets an app action ignore server facts', () => {
    const decision = authorize(user({ isAppAdmin: true }), 'app.server.delete', {
      server: { ...activeServer, deleted: true },
    });

    expect(decision).toEqual(ALLOW);
  });

  it('lets a missing server beat a non-member', () => {
    expect(authorize(user(), 'server.read', {})).toEqual(deny('NOT_FOUND'));
  });

  it('treats a deleted server as missing', () => {
    const deleted = { ...facts, server: { ...activeServer, deleted: true } };

    expect(authorize(user(), 'server.read', deleted)).toEqual(deny('NOT_FOUND'));
  });

  it.each(['left', 'removed', 'banned'] as const)(
    'lets a %s membership beat SERVER_DISABLED',
    (state) => {
      const disabled: Facts = {
        server: { ...activeServer, status: 'disabled' },
        membership: { role: 'member', state },
      };

      expect(authorize(user(), 'server.read', disabled)).toEqual(deny('NOT_FOUND'));
    },
  );

  it('denies an active member of a disabled server with SERVER_DISABLED', () => {
    const disabled: Facts = { ...facts, server: { ...activeServer, status: 'disabled' } };

    expect(authorize(user(), 'channel.read', disabled)).toEqual(deny('SERVER_DISABLED'));
  });

  it('answers NOT_FOUND for a missing or deleted channel', () => {
    const missing: Facts = { server: activeServer, membership: member };
    const deleted: Facts = { ...missing, channel: { ...publicChannel, deleted: true } };

    expect(authorize(user(), 'channel.read', missing)).toEqual(deny('NOT_FOUND'));
    expect(authorize(user(), 'channel.read', deleted)).toEqual(deny('NOT_FOUND'));
  });

  it.each(['owner', 'admin', 'moderator', 'member'] as const)(
    'lets the private-channel NOT_FOUND beat the role cell for a %s',
    (role) => {
      const privateFacts: Facts = {
        server: activeServer,
        membership: { role, state: 'active' },
        channel: { ...publicChannel, visibility: 'private', callerIsMember: false },
        guards: { callerIsAuthor: true },
      };

      expect(authorize(user(), 'channel.update', privateFacts)).toEqual(deny('NOT_FOUND'));
      expect(authorize(user(), 'message.send', privateFacts)).toEqual(deny('NOT_FOUND'));
    },
  );

  it('applies the role cell once the caller is a ChannelMember of a private channel', () => {
    const privateFacts: Facts = {
      server: activeServer,
      membership: member,
      channel: { ...publicChannel, visibility: 'private', callerIsMember: true },
    };

    expect(authorize(user(), 'message.send', privateFacts)).toEqual(ALLOW);
    expect(authorize(user(), 'channel.update', privateFacts)).toEqual(deny('FORBIDDEN'));
  });

  it('refuses channelMember.list on a public channel as FORBIDDEN', () => {
    expect(authorize(user(), 'channelMember.list', facts)).toEqual(deny('FORBIDDEN'));
  });

  it('refuses channelMember.add on a public channel as FORBIDDEN', () => {
    const decision = authorize(user(), 'channelMember.add', {
      ...facts,
      guards: { targetIsActiveMember: true },
    });

    expect(decision).toEqual(deny('FORBIDDEN'));
  });

  it('gives an app admin without a Membership NOT_FOUND on server and channel actions', () => {
    const admin = user({ isAppAdmin: true });
    const withoutMembership: Facts = { server: activeServer, channel: publicChannel };

    expect(authorize(admin, 'server.update', withoutMembership)).toEqual(deny('NOT_FOUND'));
    expect(authorize(admin, 'channel.read', withoutMembership)).toEqual(deny('NOT_FOUND'));
  });
});
