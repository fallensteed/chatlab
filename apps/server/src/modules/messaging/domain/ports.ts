import type { AuditWrite, ScopeReader } from '../../servers';
import type { ChannelScopeReader, ReadStateReader } from '../../channels';
import type { Notification } from '../../realtime';
import type { MessageRecord, TimelineEventType } from './message';

export interface NewMessage {
  serverId: string;
  channelId: string;
  authorId: string;
  seq: number;
  clientKey: string;
  body: string;
  now: Date;
}

/** One row of the replay log: a reference to a message, never its text. */
export interface NewChannelEvent {
  serverId: string;
  channelId: string;
  seq: number;
  type: TimelineEventType;
  messageId: string;
  actorId: string;
  at: Date;
}

/** One keyset page request: rows strictly before `before` (newest first), at most `limit`. */
export interface HistoryPage {
  before: number | undefined;
  limit: number;
}

export interface MessageRepo {
  /** Serialises writers of one channel until the transaction ends. */
  lockChannel(channelId: string): Promise<void>;
  /** Raises the channel's `last_seq` by one and returns it. */
  nextSeq(channelId: string): Promise<number>;
  findById(messageId: string): Promise<MessageRecord | null>;
  findByClientKey(
    channelId: string,
    authorId: string,
    clientKey: string,
  ): Promise<MessageRecord | null>;
  insert(message: NewMessage): Promise<MessageRecord>;
  applyEdit(messageId: string, body: string, now: Date): Promise<MessageRecord>;
  /** Erases the text and marks the message deleted. */
  applyDelete(messageId: string, deletedBy: string, now: Date): Promise<MessageRecord>;
  appendEvent(event: NewChannelEvent): Promise<void>;
  /** Messages of a channel by seq, newest first. */
  listPage(channelId: string, page: HistoryPage): Promise<MessageRecord[]>;
}

/** Where one user has read up to in one channel. */
export interface ReadTarget {
  serverId: string;
  channelId: string;
  userId: string;
  lastReadSeq: number;
  now: Date;
}

export interface ReadStateRepo extends ReadStateReader {
  /** Moves the user's read position forward; false when the stored one is already at or past it. */
  advance(target: ReadTarget): Promise<boolean>;
}

/** What `TimelineReader` returns for one event: its reference and the message as it is now. */
export interface TimelineEvent {
  seq: number;
  type: TimelineEventType;
  actorId: string;
  at: Date;
  message: MessageRecord;
}

/** Reads the replay log for fan-out and resume. */
export interface TimelineReader {
  /** Events with a seq above `afterSeq`, in order, at most `limit`. */
  eventsAfter(channelId: string, afterSeq: number, limit: number): Promise<TimelineEvent[]>;
  /** The lowest seq still in the log, or null when the channel has no events. */
  oldestRetainedSeq(channelId: string): Promise<number | null>;
}

/** The repositories, audit writer and bus publisher of one database transaction. */
export interface MessagingTransaction {
  servers: ScopeReader;
  channels: ChannelScopeReader;
  messages: MessageRepo;
  readState: ReadStateRepo;
  recordAudit(entry: AuditWrite): Promise<void>;
  /** Publishes in this transaction: subscribers hear of it only if it commits. */
  publish(notification: Notification): Promise<void>;
}

export type RunInTransaction = <T>(work: (tx: MessagingTransaction) => Promise<T>) => Promise<T>;

export interface MessagingDependencies {
  inTransaction: RunInTransaction;
  now: () => Date;
}
