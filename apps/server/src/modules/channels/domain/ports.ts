import type { ChannelView } from '@chatlab/contracts';
import type { Notification } from '../../realtime';
import type { AuditWrite, ScopeReader } from '../../servers';

export interface ChannelRecord {
  id: string;
  serverId: string;
  name: string;
  topic: string;
  visibility: ChannelView['visibility'];
  /** Server-internal order; never leaves the server. */
  position: number;
  lastSeq: number;
  deletedAt: Date | null;
}

export interface NewChannel {
  serverId: string;
  name: string;
  topic: string;
  visibility: ChannelRecord['visibility'];
  position: number;
  now: Date;
}

export interface ChannelChanges {
  name?: string | undefined;
  topic?: string | undefined;
}

export interface LiveChannelStats {
  count: number;
  /** -1 when the server has no live channel, so the next position is `highestPosition + 1`. */
  highestPosition: number;
}

/** What the scope loader reads about one channel. */
export interface ChannelScopeReader {
  findChannel(channelId: string): Promise<ChannelRecord | null>;
  isChannelMember(channelId: string, userId: string): Promise<boolean>;
}

/** A ChannelMember with the display name the member list shows. */
export interface ChannelMemberRow {
  userId: string;
  displayName: string;
  addedBy: string;
  addedAt: Date;
}

/** A private channel as the owner's oversight list shows it: no topic, no member names. */
export interface PrivateChannelRow {
  id: string;
  name: string;
  memberCount: number;
}

/** One keyset page request: rows strictly after `after`, at most `limit`. */
export interface PageOf<Key> {
  after: Key | undefined;
  limit: number;
}

export interface ChannelGrant {
  channelId: string;
  serverId: string;
  userId: string;
  addedBy: string;
  now: Date;
}

/** Sort key of the private channel list: name, then id. */
export interface PrivateChannelKey {
  name: string;
  id: string;
}

export interface ChannelRepo extends ChannelScopeReader {
  /** Serialises channel writes of one server until the transaction ends. */
  lockServerChannels(serverId: string): Promise<void>;
  liveStats(serverId: string): Promise<LiveChannelStats>;
  /** True when a live channel of the server has this name, ignoring case. */
  isNameTaken(serverId: string, name: string, exceptChannelId?: string): Promise<boolean>;
  /** Live channels the user can see (public, or private with a ChannelMember row), in order. */
  listVisible(serverId: string, userId: string): Promise<ChannelRecord[]>;
  insert(channel: NewChannel): Promise<ChannelRecord>;
  /** Grants the user the channel; false when the user already was a ChannelMember. */
  addMember(grant: ChannelGrant): Promise<boolean>;
  findMember(channelId: string, userId: string): Promise<ChannelMemberRow | null>;
  /** Ends one grant; false when there was none. */
  removeMember(channelId: string, userId: string): Promise<boolean>;
  /** ChannelMembers by user id. */
  listMembers(channelId: string, page: PageOf<string>): Promise<ChannelMemberRow[]>;
  /** Live private channels of the server by name, then id, with member counts. */
  listPrivate(serverId: string, page: PageOf<PrivateChannelKey>): Promise<PrivateChannelRow[]>;
  update(channelId: string, changes: ChannelChanges, now: Date): Promise<ChannelRecord>;
  softDelete(channelId: string, now: Date): Promise<void>;
  setPosition(channelId: string, position: number, now: Date): Promise<void>;
  /** Drops the user's private-channel grants in one server. */
  deleteMemberships(serverId: string, userId: string): Promise<void>;
}

/** The repositories and audit writer of one database transaction. */
export interface ChannelsTransaction {
  servers: ScopeReader;
  channels: ChannelRepo;
  recordAudit(entry: AuditWrite): Promise<void>;
  /** Sends a bus reference that is delivered only if this transaction commits. */
  publish(notification: Notification): Promise<void>;
}

export type RunInTransaction = <T>(work: (tx: ChannelsTransaction) => Promise<T>) => Promise<T>;

/** How far a user has read a channel and how many live messages lie beyond it. */
export interface ReadProgress {
  lastReadSeq: number;
  unreadCount: number;
}

/** Implemented by messaging (ADR-019 item 5): one query over the caller's visible channels. */
export interface ReadStateReader {
  /** Progress per channel id; a channel the user never read maps to 0 and all its live messages. */
  progressIn(userId: string, channelIds: string[]): Promise<Map<string, ReadProgress>>;
}

export interface ChannelsDependencies {
  inTransaction: RunInTransaction;
  readState: ReadStateReader;
  now: () => Date;
}
