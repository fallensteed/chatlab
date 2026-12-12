import { z } from 'zod';
import { idSchema, timestampSchema } from './common';
import { channelViewSchema } from './channels';
import { errorBodySchema } from './errors';
import { messageViewSchema } from './messaging';
import { memberRoleSchema, memberViewSchema, serverViewSchema } from './servers';

const MAX_SUBSCRIPTIONS_PER_FRAME = 200;
const MAX_NONCE_LENGTH = 64;
const HEARTBEAT_SECONDS = 30;
const EVENT_VERSION = 1;

const sequenceSchema = z.number().int().min(0);

/** Envelope fields that differ by scope (docs/events.md, Envelope). */
const scopeFields = {
  channel: { serverId: idSchema, channelId: idSchema, seq: z.number().int().min(1) },
  server: { serverId: idSchema, channelId: idSchema.nullable(), seq: z.null() },
  user: { serverId: z.null(), channelId: z.null(), seq: z.null() },
  connection: { serverId: z.null(), channelId: z.null(), seq: z.null() },
} as const;

type Scope = keyof typeof scopeFields;

/** Builds one server-to-client event schema: the shared envelope plus a typed payload. */
function eventSchema<Type extends string, Scoped extends Scope, Payload extends z.ZodType>(
  type: Type,
  scope: Scoped,
  payload: Payload,
) {
  return z.object({
    type: z.literal(type),
    version: z.literal(EVENT_VERSION),
    id: idSchema,
    at: timestampSchema,
    scope: z.literal(scope),
    ...scopeFields[scope],
    payload,
  });
}

export const messageCreatedEventSchema = eventSchema(
  'messageCreated',
  'channel',
  z.object({ message: messageViewSchema }),
);
export const messageEditedEventSchema = eventSchema(
  'messageEdited',
  'channel',
  z.object({ message: messageViewSchema }),
);
export const messageDeletedEventSchema = eventSchema(
  'messageDeleted',
  'channel',
  z.object({ messageId: idSchema, deletedBy: idSchema }),
);

export const serverUpdatedEventSchema = eventSchema(
  'serverUpdated',
  'server',
  z.object({ server: serverViewSchema }),
);
export const serverDeletedEventSchema = eventSchema(
  'serverDeleted',
  'server',
  z.object({ reason: z.enum(['deleted', 'disabled']) }),
);
export const channelCreatedEventSchema = eventSchema(
  'channelCreated',
  'server',
  z.object({ channel: channelViewSchema }),
);
export const channelUpdatedEventSchema = eventSchema(
  'channelUpdated',
  'server',
  z.object({ channel: channelViewSchema }),
);
/** Carries no order: each receiver refetches `channel.list` to learn its own visible order. */
export const channelOrderChangedEventSchema = eventSchema(
  'channelOrderChanged',
  'server',
  z.strictObject({}),
);
export const channelDeletedEventSchema = eventSchema(
  'channelDeleted',
  'server',
  z.object({ channelId: idSchema }),
);
export const channelMemberAddedEventSchema = eventSchema(
  'channelMemberAdded',
  'server',
  z.object({ channel: channelViewSchema, userId: idSchema }),
);
export const channelMemberRemovedEventSchema = eventSchema(
  'channelMemberRemoved',
  'server',
  z.object({ channelId: idSchema, userId: idSchema }),
);
export const memberJoinedEventSchema = eventSchema(
  'memberJoined',
  'server',
  z.object({ member: memberViewSchema }),
);
export const memberLeftEventSchema = eventSchema(
  'memberLeft',
  'server',
  z.object({ userId: idSchema }),
);
export const memberRemovedEventSchema = eventSchema(
  'memberRemoved',
  'server',
  z.object({ userId: idSchema }),
);
export const memberBannedEventSchema = eventSchema(
  'memberBanned',
  'server',
  z.object({ userId: idSchema }),
);
export const memberRoleChangedEventSchema = eventSchema(
  'memberRoleChanged',
  'server',
  z.object({ userId: idSchema, role: memberRoleSchema }),
);

export const sessionRevokedEventSchema = eventSchema(
  'sessionRevoked',
  'user',
  z.object({ reason: z.enum(['signedOut', 'expired', 'disabled']) }),
);
export const readStateUpdatedEventSchema = eventSchema(
  'readStateUpdated',
  'user',
  z.object({ channelId: idSchema, lastReadSeq: sequenceSchema }),
);

export const readyEventSchema = eventSchema(
  'ready',
  'connection',
  z.object({ userId: idSchema, heartbeatSeconds: z.literal(HEARTBEAT_SECONDS) }),
);
export const subscribedEventSchema = eventSchema(
  'subscribed',
  'connection',
  z.object({ channelId: idSchema, lastSeq: sequenceSchema }),
);
export const subscribeDeniedEventSchema = eventSchema(
  'subscribeDenied',
  'connection',
  z.object({ channelId: idSchema, code: z.enum(['NOT_FOUND', 'FORBIDDEN']) }),
);
export const resyncRequiredEventSchema = eventSchema(
  'resyncRequired',
  'connection',
  z.object({
    channelId: idSchema,
    code: z.literal('RESYNC_REQUIRED'),
    reason: z.enum(['retention', 'tooFarBehind']),
    lastSeq: sequenceSchema,
  }),
);
export const pongEventSchema = eventSchema(
  'pong',
  'connection',
  z.object({ nonce: z.string().max(MAX_NONCE_LENGTH) }),
);
export const errorEventSchema = eventSchema('error', 'connection', errorBodySchema);

/** Ephemeral: channel receivers, never stored or replayed, so it carries no seq. */
export const typingStartedEventSchema = eventSchema(
  'typingStarted',
  'channel',
  z.object({ userId: idSchema }),
).extend({
  seq: z.null(),
});

/** Events of server scope, which are neither sequenced nor replayed. */
export const serverEventSchema = z.discriminatedUnion('type', [
  serverUpdatedEventSchema,
  serverDeletedEventSchema,
  channelCreatedEventSchema,
  channelUpdatedEventSchema,
  channelOrderChangedEventSchema,
  channelDeletedEventSchema,
  channelMemberAddedEventSchema,
  channelMemberRemovedEventSchema,
  memberJoinedEventSchema,
  memberLeftEventSchema,
  memberRemovedEventSchema,
  memberBannedEventSchema,
  memberRoleChangedEventSchema,
]);

/** Every frame the server may send, discriminated on `type`; an unknown type fails to parse. */
export const realtimeEventSchema = z.discriminatedUnion('type', [
  messageCreatedEventSchema,
  messageEditedEventSchema,
  messageDeletedEventSchema,
  ...serverEventSchema.options,
  sessionRevokedEventSchema,
  readStateUpdatedEventSchema,
  readyEventSchema,
  subscribedEventSchema,
  subscribeDeniedEventSchema,
  resyncRequiredEventSchema,
  pongEventSchema,
  errorEventSchema,
  typingStartedEventSchema,
]);
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;

export const subscribeFrameSchema = z.strictObject({
  type: z.literal('subscribe'),
  channels: z
    .array(z.strictObject({ channelId: idSchema, lastSeq: sequenceSchema.nullable() }))
    .max(MAX_SUBSCRIPTIONS_PER_FRAME),
});
export const unsubscribeFrameSchema = z.strictObject({
  type: z.literal('unsubscribe'),
  channelIds: z.array(idSchema).max(MAX_SUBSCRIPTIONS_PER_FRAME),
});
export const pingFrameSchema = z.strictObject({
  type: z.literal('ping'),
  nonce: z.string().max(MAX_NONCE_LENGTH),
});
export const typingFrameSchema = z.strictObject({ type: z.literal('typing'), channelId: idSchema });

/** Every frame a client may send; strict, so unknown keys are rejected. */
export const clientFrameSchema = z.discriminatedUnion('type', [
  subscribeFrameSchema,
  unsubscribeFrameSchema,
  pingFrameSchema,
  typingFrameSchema,
]);
export type ClientFrame = z.infer<typeof clientFrameSchema>;
