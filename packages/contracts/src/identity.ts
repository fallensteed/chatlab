import { z } from 'zod';
import { idSchema } from './common';

/** Only same-origin relative paths are valid return targets (no open redirect). */
const returnToSchema = z
  .string()
  .max(2048)
  .regex(/^\/(?![/\\])/, 'returnTo must be a relative path');

export const authLoginRequestSchema = z.strictObject({ returnTo: returnToSchema.optional() });
export type AuthLoginRequest = z.infer<typeof authLoginRequestSchema>;

export const authCallbackRequestSchema = z.strictObject({
  code: z.string().min(1).max(2048),
  state: z.string().min(1).max(512),
});
export type AuthCallbackRequest = z.infer<typeof authCallbackRequestSchema>;

export const meReadResponseSchema = z.object({
  id: idSchema,
  displayName: z.string(),
  isAppAdmin: z.boolean(),
});
export type MeReadResponse = z.infer<typeof meReadResponseSchema>;
