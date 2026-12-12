import type { Queryable } from '../../../db/client';
import type { Notification } from '../../realtime';
import type { MemberRole, MembershipState } from './authorize';
import type { InviteFacts } from './invite';

export interface ServerRecord {
  id: string;
  name: string;
  visibility: 'public' | 'invite_only';
  status: 'active' | 'disabled';
  deletedAt: Date | null;
}

export interface MembershipRecord {
  id: string;
  userId: string;
  role: MemberRole;
  state: MembershipState;
}

export interface MemberListRow {
  userId: string;
  displayName: string;
  role: MemberRole;
}

export interface BannedRow {
  userId: string;
  displayName: string;
  reason: string | null;
  bannedAt: Date;
}

/** Sort key of the ban list: when the ban was recorded, then user id. */
export interface BannedKey {
  bannedAt: Date;
  userId: string;
}

export interface JoinedServerRow {
  server: ServerRecord;
  role: MemberRole;
}

/** Sort key of server lists: name, then id. */
export interface ServerKey {
  name: string;
  id: string;
}

export interface NewServer {
  name: string;
  visibility: ServerRecord['visibility'];
  createdBy: string;
  now: Date;
}

export interface ServerChanges {
  name?: string | undefined;
  visibility?: ServerRecord['visibility'] | undefined;
}

/** Reads the facts the permission rule needs; channels reuse it through the module index. */
export interface ScopeReader {
  findServer(serverId: string): Promise<ServerRecord | null>;
  findMembership(serverId: string, userId: string): Promise<MembershipRecord | null>;
}

export interface ServerRepo extends ScopeReader {
  insertServer(server: NewServer): Promise<ServerRecord>;
  insertOwner(serverId: string, userId: string, now: Date): Promise<void>;
  update(serverId: string, changes: ServerChanges, now: Date): Promise<ServerRecord>;
  softDelete(serverId: string, now: Date): Promise<void>;
  /** Makes the user an 'active' 'member', creating the row or reactivating a left or removed one. */
  activateMember(serverId: string, userId: string, now: Date): Promise<MembershipRecord>;
  listJoined(userId: string, page: PageOf<ServerKey>): Promise<JoinedServerRow[]>;
  listPublic(page: PageOf<ServerKey>): Promise<ServerRecord[]>;
  listActiveMembers(serverId: string, page: PageOf<string>): Promise<MemberListRow[]>;
  findActiveMember(serverId: string, userId: string): Promise<MemberListRow | null>;
  countActiveOwners(serverId: string): Promise<number>;
  setRole(serverId: string, userId: string, role: MemberRole, now: Date): Promise<void>;
  /** Banned Memberships, most recently banned first, then by user id. */
  listBanned(serverId: string, page: PageOf<BannedKey>): Promise<BannedRow[]>;
  /** Moves a Membership to a new state; the role always becomes 'member'. */
  endMembership(serverId: string, userId: string, end: MembershipEnd): Promise<void>;
}

export interface MembershipEnd {
  state: MembershipState;
  banReason: string | null;
  now: Date;
}

export interface InviteRecord extends InviteFacts {
  id: string;
  serverId: string;
  codeHint: string;
  createdBy: string;
}

export interface NewInvite {
  serverId: string;
  codeHash: Buffer;
  codeHint: string;
  createdBy: string;
  maxUses: number | null;
  expiresAt: Date;
  now: Date;
}

export interface InviteRepo {
  insert(invite: NewInvite): Promise<InviteRecord>;
  /** Finds an invite by code hash and locks the row until the transaction ends. */
  lockByHash(codeHash: Buffer): Promise<InviteRecord | null>;
  find(serverId: string, inviteId: string): Promise<InviteRecord | null>;
  /** Invites of a server, newest id first, those with an id below `page.after`. */
  list(serverId: string, page: PageOf<string>): Promise<InviteRecord[]>;
  recordUse(inviteId: string, state: 'active' | 'exhausted', now: Date): Promise<void>;
  end(inviteId: string, state: 'expired' | 'revoked', now: Date): Promise<void>;
}

/** Keyset page request; repositories return up to `limit + 1` rows so callers can see a next page. */
export interface PageOf<Key> {
  after: Key | undefined;
  limit: number;
}

/** Who may create servers (ADR-018 item 3); admin's settings implement it from Phase 6. */
export interface ServerCreationPolicy {
  current(): Promise<'everyone' | 'app_admins'>;
}

export interface AuditWrite {
  at: Date;
  actorId: string;
  serverId: string;
  action: string;
  targetType: string;
  targetId: string;
  /** Set when the entry's scope resolves through a channel; audit.listServer filters on it. */
  channelId?: string;
  before?: unknown;
  after?: unknown;
  requestId: string;
}

/** The repositories and audit writer of one database transaction. */
export interface ServersTransaction {
  servers: ServerRepo;
  invites: InviteRepo;
  /** The open transaction itself, handed to the membership-ended hook. */
  handle: Queryable;
  recordAudit(entry: AuditWrite): Promise<void>;
  /** Sends a bus reference that is delivered only if this transaction commits. */
  publish(notification: Notification): Promise<void>;
}

export type RunInTransaction = <T>(work: (tx: ServersTransaction) => Promise<T>) => Promise<T>;

/** Who calls and which request this is; every use case takes one. */
export interface Caller {
  userId: string;
  displayName: string;
  userStatus: 'active' | 'disabled';
  isAppAdmin: boolean;
  requestId: string;
}

/** Called inside the transaction of every Membership that leaves 'active'; a throw rolls it back. */
export interface MembershipEndedHook {
  membershipEnded(tx: Queryable, serverId: string, userId: string): Promise<void>;
}

export interface ServersDependencies {
  membershipEndedHook: MembershipEndedHook;
  randomBytes: (size: number) => Uint8Array;
  inTransaction: RunInTransaction;
  creationPolicy: ServerCreationPolicy;
  now: () => Date;
}
