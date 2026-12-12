import { z } from 'zod';
import { idSchema } from './common';

/** Longest return path stored with a login attempt. */
export const MAX_RETURN_PATH_LENGTH = 512;
/** Where sign-in lands when the requested return path is absent or unusable. */
export const DEFAULT_RETURN_PATH = '/';

const LAST_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;

const hasControlCharacter = (text: string): boolean =>
  Array.from({ length: text.length }, (_, index) => text.charCodeAt(index)).some(
    (code) => code <= LAST_CONTROL_CODE || code === DELETE_CODE,
  );

/** Only same-origin relative paths are valid return targets (no open redirect); others become `/`. */
export const returnToSchema = z
  .string()
  .max(MAX_RETURN_PATH_LENGTH)
  .regex(/^\/(?![/\\])/)
  .refine((path) => !hasControlCharacter(path))
  .catch(DEFAULT_RETURN_PATH)
  .default(DEFAULT_RETURN_PATH);

export const authLoginRequestSchema = z.strictObject({ returnTo: returnToSchema });
export type AuthLoginRequest = z.infer<typeof authLoginRequestSchema>;

/** Not strict: issuers add keys such as `session_state` that are dropped. */
export const authCallbackRequestSchema = z.object({
  code: z.string().max(2048).optional(),
  state: z.string().max(512).optional(),
  iss: z.string().max(2048).optional(),
  error: z.string().max(512).optional(),
});
export type AuthCallbackRequest = z.infer<typeof authCallbackRequestSchema>;

export const meReadResponseSchema = z.object({
  id: idSchema,
  displayName: z.string(),
  isAppAdmin: z.boolean(),
});
export type MeReadResponse = z.infer<typeof meReadResponseSchema>;
