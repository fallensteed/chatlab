import type { AttachmentView, MessageView } from '@chatlab/contracts';
import type { AttachmentStore } from './ports';

export type MessageState = 'live' | 'deleted';
export type TimelineEventType = 'messageCreated' | 'messageEdited' | 'messageDeleted';

/** A message as stored, with its author's display name. */
export interface MessageRecord {
  id: string;
  serverId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  /** The channel seq of its creation. */
  seq: number;
  clientKey: string;
  body: string | null;
  state: MessageState;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  deletedBy: string | null;
  /** Uploads of a live message in upload order; filled by `withAttachments`, empty from the repo. */
  attachments: AttachmentView[];
}

/**
 * The public shape of a message for one viewer. Only the author sees `clientKey`, so the
 * composer can match its pending message.
 */
export function toMessageView(message: MessageRecord, viewerId: string): MessageView {
  return {
    id: message.id,
    channelId: message.channelId,
    serverId: message.serverId,
    seq: message.seq,
    author: { id: message.authorId, displayName: message.authorName },
    body: message.body,
    state: message.state,
    createdAt: message.createdAt.toISOString(),
    editedAt: message.editedAt?.toISOString() ?? null,
    ...(message.authorId === viewerId && { clientKey: message.clientKey }),
    attachments: message.attachments,
  };
}

/** Returns the records with the attachments the store holds for them. */
export async function withAttachments(
  store: AttachmentStore,
  records: readonly MessageRecord[],
): Promise<MessageRecord[]> {
  const views = await store.viewsForMessages(records.map((record) => record.id));
  return records.map((record) => ({ ...record, attachments: views.get(record.id) ?? [] }));
}
