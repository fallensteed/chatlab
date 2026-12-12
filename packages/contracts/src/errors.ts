import { z } from 'zod';

/** Every error code a REST route may return (docs/api.md). */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'ORIGIN_REJECTED',
  'USER_DISABLED',
  'SERVER_DISABLED',
  'BANNED',
  'NOT_FOUND',
  'CONFLICT',
  'LAST_OWNER',
  'IDEMPOTENCY_CONFLICT',
  'UPLOAD_REJECTED',
  'UPLOAD_NOT_READY',
  'INVITE_INVALID',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'INTERNAL',
  'UNAVAILABLE',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

const validationDetailSchema = z.object({ path: z.string(), issue: z.string() });

/** The body inside the envelope; `details` belongs to VALIDATION_FAILED only. */
export const errorBodySchema = z
  .object({
    code: errorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    details: z.array(validationDetailSchema).optional(),
  })
  .refine((error) => error.details === undefined || error.code === 'VALIDATION_FAILED', {
    error: 'details are only allowed for VALIDATION_FAILED',
    path: ['details'],
  });

/** Envelope of every failed response. */
export const errorResponseSchema = z.object({ error: errorBodySchema });
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
