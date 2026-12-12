import { z } from 'zod';

/** The values of the message `state` CHECK constraint. */
export const messageStateSchema = z.enum(['live', 'deleted']);

/** The values of the channel_event `type` CHECK constraint. */
export const timelineEventTypeSchema = z.enum([
  'messageCreated',
  'messageEdited',
  'messageDeleted',
]);
