import { z } from 'zod';
import {
  idSchema,
  pageRequestSchema,
  pageResponseSchema,
  timestampSchema,
  trimmedText,
} from './common';
import { attachmentViewSchema } from './files';

const MESSAGE_BODY_MAX = 4000;
const ATTACHMENTS_PER_MESSAGE_MAX = 10;

const messageBodySchema = trimmedText(1, MESSAGE_BODY_MAX);

export const messageViewSchema = z.object({
  id: idSchema,
  channelId: idSchema,
  serverId: idSchema,
  seq: z.number().int().min(1),
  author: z.object({ id: idSchema, displayName: z.string() }),
  body: z.string().nullable(),
  state: z.enum(['live', 'deleted']),
  createdAt: timestampSchema,
  editedAt: timestampSchema.nullable(),
  /** Present only in frames to the author, so the composer can match its pending message. */
  clientKey: idSchema.optional(),
  attachments: z.array(attachmentViewSchema).max(ATTACHMENTS_PER_MESSAGE_MAX),
});
export type MessageView = z.infer<typeof messageViewSchema>;

export const messageListRequestSchema = pageRequestSchema;
export type MessageListRequest = z.infer<typeof messageListRequestSchema>;
export const messageListResponseSchema = pageResponseSchema(messageViewSchema);
export type MessageListResponse = z.infer<typeof messageListResponseSchema>;

export const messageSendRequestSchema = z
  .strictObject({
    clientKey: idSchema,
    body: messageBodySchema.optional(),
    attachmentIds: z.array(idSchema).max(ATTACHMENTS_PER_MESSAGE_MAX).optional(),
  })
  .refine((message) => message.body !== undefined || (message.attachmentIds?.length ?? 0) > 0, {
    error: 'a body or an attachment is required',
    path: ['body'],
  });
export type MessageSendRequest = z.infer<typeof messageSendRequestSchema>;
export const messageSendResponseSchema = messageViewSchema;
export type MessageSendResponse = z.infer<typeof messageSendResponseSchema>;

export const messageEditRequestSchema = z.strictObject({ body: messageBodySchema });
export type MessageEditRequest = z.infer<typeof messageEditRequestSchema>;
export const messageEditResponseSchema = messageViewSchema;
export type MessageEditResponse = z.infer<typeof messageEditResponseSchema>;

export const readStateUpdateRequestSchema = z.strictObject({
  lastReadSeq: z.number().int().min(0),
});
export type ReadStateUpdateRequest = z.infer<typeof readStateUpdateRequestSchema>;
export const readStateUpdateResponseSchema = z.object({
  lastReadSeq: z.number().int().min(0),
  unreadCount: z.number().int().min(0),
});
export type ReadStateUpdateResponse = z.infer<typeof readStateUpdateResponseSchema>;
