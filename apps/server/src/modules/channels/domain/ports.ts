import type { ChannelView } from '@chatlab/contracts';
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

export interface ChannelRepo extends ChannelScopeReader {
  /** Serialises channel writes of one server until the transaction ends. */
  lockServerChannels(serverId: string): Promise<void>;
  liveStats(serverId: string): Promise<LiveChannelStats>;
  /** True when a live channel of the server has this name, ignoring case. */
  isNameTaken(serverId: string, name: string, exceptChannelId?: string): Promise<boolean>;
  /** Live channels the user can see (public, or private with a ChannelMember row), in order. */
  listVisible(serverId: string, userId: string): Promise<ChannelRecord[]>;
  insert(channel: NewChannel): Promise<ChannelRecord>;
  addMember(channelId: string, serverId: string, userId: string, now: Date): Promise<void>;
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
}

export type RunInTransaction = <T>(work: (tx: ChannelsTransaction) => Promise<T>) => Promise<T>;

export interface ChannelsDependencies {
  inTransaction: RunInTransaction;
  now: () => Date;
}
