import type { ServerView } from '@chatlab/contracts';
import { authorize, type Facts, type GuardFacts, type Subject } from './authorize';
import { ServerRuleError } from './errors';
import type { AuditWrite, Caller, MembershipRecord, ScopeReader, ServerRecord } from './ports';

/** The server and the caller's Membership as stored, with the facts `authorize` reads. */
export interface ServerScope {
  server: ServerRecord | null;
  membership: MembershipRecord | null;
  facts: Facts;
}

/** Loads the server-scope facts for one caller; channels reuse this loader. */
export async function loadServerScope(
  reader: ScopeReader,
  serverId: string,
  userId: string,
  guards?: GuardFacts,
): Promise<ServerScope> {
  const [server, membership] = await Promise.all([
    reader.findServer(serverId),
    reader.findMembership(serverId, userId),
  ]);
  const facts: Facts = {
    ...(server && {
      server: {
        deleted: server.deletedAt !== null,
        status: server.status,
        visibility: server.visibility,
      },
    }),
    ...(membership && { membership: { role: membership.role, state: membership.state } }),
    ...(guards && { guards }),
  };
  return { server, membership, facts };
}

/** The permission subject of a caller whose session the hook has already accepted. */
export function subjectOf(caller: Caller): Subject {
  return { sessionState: 'active', userStatus: caller.userStatus, isAppAdmin: caller.isAppAdmin };
}

/** Runs `authorize` and turns a denial into a `ServerRuleError` carrying its code. */
export function requireAllowed(caller: Caller, actionId: string, facts: Facts): void {
  const decision = authorize(subjectOf(caller), actionId, facts);
  if (!decision.allowed) throw new ServerRuleError(decision.code, `Not allowed: ${actionId}`);
}

/** The public shape of a server. */
export function toServerView(server: ServerRecord): ServerView {
  return { id: server.id, name: server.name, visibility: server.visibility };
}

/** Narrows a fact that `authorize` has just proven present; absence here is a bug. */
export function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('authorized scope is incomplete');
  return value;
}

interface AuditTarget {
  serverId: string;
  action: string;
  targetType: string;
  targetId: string;
  channelId?: string;
  before?: unknown;
  after?: unknown;
}

/** Builds the audit entry of one action by the caller on a server. */
export function auditOf(caller: Caller, now: Date, target: AuditTarget): AuditWrite {
  return { at: now, actorId: caller.userId, requestId: caller.requestId, ...target };
}
