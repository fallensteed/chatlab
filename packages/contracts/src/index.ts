import { z } from 'zod';

/** Largest page a client may request. */
export const MAX_PAGE_SIZE = 100;
/** Page size used when a client does not ask for one. */
export const DEFAULT_PAGE_SIZE = 50;

/** Identifier of any stored entity (UUID). */
export const idSchema = z.string().uuid();
export type Id = z.infer<typeof idSchema>;

/** Cursor pagination request; `limit` is coerced so query strings work. */
export const pageRequestSchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).optional(),
});
export type PageRequest = z.infer<typeof pageRequestSchema>;

/** Body of the health endpoint. */
export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;
