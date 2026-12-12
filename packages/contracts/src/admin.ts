import { z } from 'zod';
import { idSchema, pageResponseSchema } from './common';
import { serverViewSchema } from './servers';

export const serverCreationPolicySchema = z.enum(['everyone', 'app_admins']);

export const appUserListResponseSchema = pageResponseSchema(
  z.object({
    id: idSchema,
    displayName: z.string(),
    email: z.string().nullable(),
    status: z.enum(['active', 'disabled']),
    isAppAdmin: z.boolean(),
  }),
);
export type AppUserListResponse = z.infer<typeof appUserListResponseSchema>;

export const appServerListResponseSchema = pageResponseSchema(
  serverViewSchema.extend({
    status: z.enum(['active', 'disabled']),
    memberCount: z.number().int().min(0),
  }),
);
export type AppServerListResponse = z.infer<typeof appServerListResponseSchema>;

export const appSettingsReadResponseSchema = z.object({
  serverCreation: serverCreationPolicySchema,
});
export type AppSettingsReadResponse = z.infer<typeof appSettingsReadResponseSchema>;
export const appSettingsUpdateRequestSchema = z.strictObject({
  serverCreation: serverCreationPolicySchema,
});
export type AppSettingsUpdateRequest = z.infer<typeof appSettingsUpdateRequestSchema>;
export const appSettingsUpdateResponseSchema = appSettingsReadResponseSchema;
export type AppSettingsUpdateResponse = z.infer<typeof appSettingsUpdateResponseSchema>;
