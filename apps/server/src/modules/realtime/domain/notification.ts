import { idSchema } from '@chatlab/contracts';
import { z } from 'zod';

const NOTIFICATION_SCOPES = ['channel', 'server', 'user', 'connection'] as const;
const MAX_TYPE_LENGTH = 64;

/**
 * What crosses the bus (ADR-019 item 3): where and what happened, never content.
 * Strict, so a ref carrying a body or a name is refused before it is sent.
 */
export const notificationSchema = z.strictObject({
  scope: z.enum(NOTIFICATION_SCOPES),
  type: z.string().min(1).max(MAX_TYPE_LENGTH),
  serverId: idSchema.optional(),
  channelId: idSchema.optional(),
  seq: z.number().int().min(0).optional(),
  userId: idSchema.optional(),
  sessionId: idSchema.optional(),
});

export type Notification = z.infer<typeof notificationSchema>;
