import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import { channel } from '../../channels';
import { appUser } from '../../identity';
import type { MessageRecord } from '../domain/message';
import type { MessageRepo } from '../domain/ports';
import { messageStateSchema } from './stored-values';
import { channelEvent, message } from './schema';

export const messageColumns = {
  id: message.id,
  serverId: message.serverId,
  channelId: message.channelId,
  authorId: message.authorId,
  authorName: appUser.displayName,
  seq: message.seq,
  clientKey: message.clientKey,
  body: message.body,
  state: message.state,
  createdAt: message.createdAt,
  editedAt: message.editedAt,
  deletedAt: message.deletedAt,
  deletedBy: message.deletedBy,
};

type MessageRow = Omit<MessageRecord, 'state' | 'attachments'> & { state: string };

/** The state column is guarded by a CHECK constraint; parsing makes the type honest. */
export const toMessageRecord = (row: MessageRow): MessageRecord => ({
  ...row,
  state: messageStateSchema.parse(row.state),
  attachments: [],
});

/** Selects messages with their author's name; shared with the timeline reader. */
export const selectMessages = (tx: Queryable) =>
  tx.select(messageColumns).from(message).innerJoin(appUser, eq(appUser.id, message.authorId));

/** Rereads one message by id after a write, with its author's name. */
async function reread(tx: Queryable, messageId: string): Promise<MessageRecord> {
  const [row] = await selectMessages(tx).where(eq(message.id, messageId));
  if (row === undefined) throw new Error('statement returned no row');
  return toMessageRecord(row);
}

type Reads = Pick<MessageRepo, 'findById' | 'findByClientKey' | 'listPage'>;
type Writes = Pick<MessageRepo, 'insert' | 'applyEdit' | 'applyDelete' | 'appendEvent'>;
type Sequencing = Pick<MessageRepo, 'lockChannel' | 'nextSeq'>;

const sequencingOf = (tx: Queryable): Sequencing => ({
  async lockChannel(channelId) {
    await tx.execute(sql`SELECT 1 FROM ${channel} WHERE ${channel.id} = ${channelId} FOR UPDATE`);
  },
  async nextSeq(channelId) {
    const [row] = await tx
      .update(channel)
      .set({ lastSeq: sql`${channel.lastSeq} + 1` })
      .where(eq(channel.id, channelId))
      .returning({ lastSeq: channel.lastSeq });
    if (row === undefined) throw new Error('statement returned no row');
    return row.lastSeq;
  },
});

const readsOf = (tx: Queryable): Reads => ({
  async findById(messageId) {
    const [row] = await selectMessages(tx).where(eq(message.id, messageId));
    return row ? toMessageRecord(row) : null;
  },
  async findByClientKey(channelId, authorId, clientKey) {
    const [row] = await selectMessages(tx).where(
      and(
        eq(message.channelId, channelId),
        eq(message.authorId, authorId),
        eq(message.clientKey, clientKey),
      ),
    );
    return row ? toMessageRecord(row) : null;
  },
  async listPage(channelId, page) {
    const rows = await selectMessages(tx)
      .where(
        and(
          eq(message.channelId, channelId),
          page.before === undefined ? undefined : lt(message.seq, page.before),
        ),
      )
      .orderBy(desc(message.seq))
      .limit(page.limit);
    return rows.map(toMessageRecord);
  },
});

const writesOf = (tx: Queryable): Writes => ({
  async insert(newMessage) {
    const [row] = await tx
      .insert(message)
      .values({
        serverId: newMessage.serverId,
        channelId: newMessage.channelId,
        authorId: newMessage.authorId,
        seq: newMessage.seq,
        clientKey: newMessage.clientKey,
        body: newMessage.body,
        createdAt: newMessage.now,
      })
      .returning({ id: message.id });
    if (row === undefined) throw new Error('statement returned no row');
    return reread(tx, row.id);
  },
  async applyEdit(messageId, body, now) {
    await tx.update(message).set({ body, editedAt: now }).where(eq(message.id, messageId));
    return reread(tx, messageId);
  },
  async applyDelete(messageId, deletedBy, now) {
    await tx
      .update(message)
      .set({ body: null, state: 'deleted', deletedAt: now, deletedBy })
      .where(eq(message.id, messageId));
    return reread(tx, messageId);
  },
  async appendEvent(event) {
    await tx.insert(channelEvent).values(event);
  },
});

/** Message storage over PostgreSQL; `tx` is the transaction the use case runs in. */
export function createMessageRepo(tx: Queryable): MessageRepo {
  return { ...sequencingOf(tx), ...readsOf(tx), ...writesOf(tx) };
}
