import { z } from 'zod';
import { idSchema, pageResponseSchema, timestampSchema, trimmedText } from './common';

const CHANNEL_NAME_MAX = 80;
const CHANNEL_TOPIC_MAX = 250;
const CHANNEL_REORDER_MAX = 500;

export const channelVisibilitySchema = z.enum(['public', 'private']);

const channelNameSchema = trimmedText(1, CHANNEL_NAME_MAX);
const channelTopicSchema = trimmedText(0, CHANNEL_TOPIC_MAX);

/**
 * No position: a raw position would reveal hidden private channels through its gaps.
 * Order is the order of `channel.list` items.
 */
export const channelViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  topic: z.string(),
  visibility: channelVisibilitySchema,
  lastSeq: z.number().int().min(0),
});
export type ChannelView = z.infer<typeof channelViewSchema>;

const channelListItemSchema = channelViewSchema.extend({
  lastReadSeq: z.number().int().min(0),
  unreadCount: z.number().int().min(0),
});
/** Channels are unpaged (at most 500 per server) and listed in the server's order. */
export const channelListResponseSchema = z.object({ items: z.array(channelListItemSchema) });
export type ChannelListResponse = z.infer<typeof channelListResponseSchema>;

export const channelCreateRequestSchema = z.strictObject({
  name: channelNameSchema,
  topic: channelTopicSchema.optional(),
  visibility: channelVisibilitySchema.default('public'),
});
export type ChannelCreateRequest = z.infer<typeof channelCreateRequestSchema>;
export const channelCreateResponseSchema = channelViewSchema;
export type ChannelCreateResponse = z.infer<typeof channelCreateResponseSchema>;

export const channelReorderRequestSchema = z.strictObject({
  channelIds: z.array(idSchema).min(1).max(CHANNEL_REORDER_MAX),
});
export type ChannelReorderRequest = z.infer<typeof channelReorderRequestSchema>;

/** Visibility is fixed at creation, so it is not a key here and strictness rejects it. */
export const channelUpdateRequestSchema = z
  .strictObject({ name: channelNameSchema.optional(), topic: channelTopicSchema.optional() })
  .refine((body) => Object.keys(body).length > 0, { error: 'at least one field is required' });
export type ChannelUpdateRequest = z.infer<typeof channelUpdateRequestSchema>;
export const channelUpdateResponseSchema = channelViewSchema;
export type ChannelUpdateResponse = z.infer<typeof channelUpdateResponseSchema>;

export const channelMemberViewSchema = z.object({
  userId: idSchema,
  displayName: z.string(),
  addedBy: idSchema,
  addedAt: timestampSchema,
});
export type ChannelMemberView = z.infer<typeof channelMemberViewSchema>;
export const channelMemberListResponseSchema = pageResponseSchema(channelMemberViewSchema);
export type ChannelMemberListResponse = z.infer<typeof channelMemberListResponseSchema>;
export const channelMemberAddResponseSchema = channelMemberViewSchema;
export type ChannelMemberAddResponse = z.infer<typeof channelMemberAddResponseSchema>;

/** Owners see only these fields of a private channel they are not in. */
export const privateChannelListResponseSchema = pageResponseSchema(
  z.object({ id: idSchema, name: z.string(), memberCount: z.number().int().min(0) }),
);
export type PrivateChannelListResponse = z.infer<typeof privateChannelListResponseSchema>;
export const privateChannelJoinResponseSchema = channelViewSchema;
export type PrivateChannelJoinResponse = z.infer<typeof privateChannelJoinResponseSchema>;
