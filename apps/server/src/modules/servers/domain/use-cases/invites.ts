import type {
  InviteAcceptRequest,
  InviteAcceptResponse,
  InviteCreateRequest,
  InviteCreateResponse,
  InviteListResponse,
  InviteView,
  PageRequest,
  ServerView,
} from '@chatlab/contracts';
import { authorize, type DenyCode } from '../authorize';
import { ServerRuleError } from '../errors';
import { decideAccept, expiryFor } from '../invite';
import { generateInviteCode, hashInviteCode } from '../invite-code';
import { decodeCursor, toPage } from '../paging';
import type { Caller, InviteRecord, ServersDependencies, ServersTransaction } from '../ports';
import {
  auditOf,
  loadServerScope,
  present,
  requireAllowed,
  subjectOf,
  toServerView,
} from '../scope';

const INVITE_KEY_SIZE = 1;

const toInviteView = (invite: InviteRecord): InviteView => ({
  id: invite.id,
  codeHint: invite.codeHint,
  state: invite.state,
  uses: invite.uses,
  maxUses: invite.maxUses,
  expiresAt: invite.expiresAt.toISOString(),
  createdBy: invite.createdBy,
});

/** Makes an invite; the code is in this result only and is never stored (`invite.create`). */
export function createInvite(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  request: InviteCreateRequest,
): Promise<InviteCreateResponse> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'invite.create', scope.facts);
    const generated = generateInviteCode(deps.randomBytes);
    const maxUses = request.maxUses ?? null;
    const created = await tx.invites.insert({
      serverId,
      codeHash: generated.codeHash,
      codeHint: generated.codeHint,
      createdBy: caller.userId,
      maxUses,
      expiresAt: expiryFor(now, request.expiresInHours),
      now,
    });
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'invite.create',
        targetType: 'invite',
        targetId: created.id,
        after: { maxUses, expiresAt: created.expiresAt.toISOString() },
      }),
    );
    return { ...toInviteView(created), code: generated.code };
  });
}

/** Lists a server's invites, newest id first, without codes (`invite.list`). */
export function listInvites(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  page: PageRequest,
): Promise<InviteListResponse> {
  const after = decodeCursor(page.cursor, INVITE_KEY_SIZE)?.[0];
  return deps.inTransaction(async (tx) => {
    const scope = await loadServerScope(tx.servers, serverId, caller.userId);
    requireAllowed(caller, 'invite.list', scope.facts);
    const rows = await tx.invites.list(serverId, { after, limit: page.limit + 1 });
    return toPage(rows, page.limit, toInviteView, (row) => [row.id]);
  });
}

/** Revokes an active invite; a moderator may revoke only their own (`invite.revoke`). */
export function revokeInvite(
  deps: ServersDependencies,
  caller: Caller,
  serverId: string,
  inviteId: string,
): Promise<void> {
  const now = deps.now();
  return deps.inTransaction(async (tx) => {
    const found = await tx.invites.find(serverId, inviteId);
    const callerIsCreator = found?.createdBy === caller.userId;
    const scope = await loadServerScope(tx.servers, serverId, caller.userId, { callerIsCreator });
    requireAllowed(caller, 'invite.revoke', scope.facts);
    if (found?.state !== 'active') throw new ServerRuleError('NOT_FOUND', 'Invite not found');
    await tx.invites.end(found.id, 'revoked', now);
    await tx.recordAudit(
      auditOf(caller, now, {
        serverId,
        action: 'invite.revoke',
        targetType: 'invite',
        targetId: found.id,
      }),
    );
  });
}

type AcceptResult = { denied: DenyCode } | { accepted: InviteAcceptResponse };

/**
 * Accepts an invite by code (`invite.accept`). A refusal is returned out of the transaction
 * and thrown after it, so that marking a seen-expired invite is committed.
 */
export async function acceptInvite(
  deps: ServersDependencies,
  caller: Caller,
  request: InviteAcceptRequest,
): Promise<InviteAcceptResponse> {
  const now = deps.now();
  const result = await deps.inTransaction<AcceptResult>(async (tx) => {
    const found = await tx.invites.lockByHash(hashInviteCode(request.code));
    if (found === null) return { denied: 'INVITE_INVALID' };
    const scope = await loadServerScope(tx.servers, found.serverId, caller.userId);
    const isActiveMember = scope.membership?.state === 'active';
    const outcome = decideAccept(found, isActiveMember, now);
    if (outcome === 'expired') await tx.invites.end(found.id, 'expired', now);
    const serverIsLive = scope.server !== null && scope.server.deletedAt === null;
    const inviteUsable = serverIsLive && outcome !== 'expired' && outcome !== 'unusable';
    const decision = authorize(subjectOf(caller), 'invite.accept', {
      ...scope.facts,
      guards: { inviteUsable },
    });
    if (!decision.allowed) return { denied: decision.code };
    const server = toServerView(present(scope.server));
    if (outcome === 'alreadyMember') {
      const { role } = present(scope.membership);
      return { accepted: { server, member: memberOf(caller, role) } };
    }
    return {
      accepted: await join(tx, caller, found, {
        server,
        now,
        exhausts: outcome === 'joinAndExhaust',
      }),
    };
  });
  if ('denied' in result) throw new ServerRuleError(result.denied, 'Not allowed: invite.accept');
  return result.accepted;
}

async function join(
  tx: ServersTransaction,
  caller: Caller,
  found: InviteRecord,
  context: { server: ServerView; now: Date; exhausts: boolean },
): Promise<InviteAcceptResponse> {
  const { server, now, exhausts } = context;
  const membership = await tx.servers.activateMember(found.serverId, caller.userId, now);
  await tx.invites.recordUse(found.id, exhausts ? 'exhausted' : 'active', now);
  await tx.recordAudit(
    auditOf(caller, now, {
      serverId: found.serverId,
      action: 'invite.accept',
      targetType: 'invite',
      targetId: found.id,
      after: { userId: caller.userId },
    }),
  );
  await tx.publish({
    scope: 'server',
    type: 'memberJoined',
    serverId: found.serverId,
    userId: caller.userId,
  });
  return { server, member: memberOf(caller, membership.role) };
}

function memberOf(caller: Caller, role: InviteAcceptResponse['member']['role']) {
  return { userId: caller.userId, displayName: caller.displayName, role };
}
