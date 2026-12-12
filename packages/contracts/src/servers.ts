import { z } from 'zod';
import { idSchema, pageResponseSchema, timestampSchema, trimmedText } from './common';

const SERVER_NAME_MAX = 100;
const BAN_REASON_MAX = 500;
const INVITE_MAX_USES = 1000;
const INVITE_MAX_HOURS = 720;
const INVITE_DEFAULT_HOURS = 168;
const INVITE_CODE_MAX = 256;

export const serverVisibilitySchema = z.enum(['public', 'invite_only']);
export const memberRoleSchema = z.enum(['owner', 'admin', 'moderator', 'member']);
export type MemberRole = z.infer<typeof memberRoleSchema>;

const serverNameSchema = trimmedText(1, SERVER_NAME_MAX);

export const serverViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  visibility: serverVisibilitySchema,
});
export type ServerView = z.infer<typeof serverViewSchema>;

export const memberViewSchema = z.object({
  userId: idSchema,
  displayName: z.string(),
  role: memberRoleSchema,
});
export type MemberView = z.infer<typeof memberViewSchema>;

const serverWithRoleSchema = serverViewSchema.extend({ myRole: memberRoleSchema });

export const serverListResponseSchema = pageResponseSchema(serverWithRoleSchema);
export type ServerListResponse = z.infer<typeof serverListResponseSchema>;
export const serverDirectoryResponseSchema = pageResponseSchema(serverViewSchema);
export type ServerDirectoryResponse = z.infer<typeof serverDirectoryResponseSchema>;

export const serverCreateRequestSchema = z.strictObject({
  name: serverNameSchema,
  visibility: serverVisibilitySchema,
});
export type ServerCreateRequest = z.infer<typeof serverCreateRequestSchema>;
export const serverCreateResponseSchema = serverWithRoleSchema;
export type ServerCreateResponse = z.infer<typeof serverCreateResponseSchema>;

export const serverJoinResponseSchema = memberViewSchema;
export type ServerJoinResponse = z.infer<typeof serverJoinResponseSchema>;

export const inviteAcceptRequestSchema = z.strictObject({
  code: z.string().min(1).max(INVITE_CODE_MAX),
});
export type InviteAcceptRequest = z.infer<typeof inviteAcceptRequestSchema>;
export const inviteAcceptResponseSchema = z.object({
  server: serverViewSchema,
  member: memberViewSchema,
});
export type InviteAcceptResponse = z.infer<typeof inviteAcceptResponseSchema>;

export const serverReadResponseSchema = serverWithRoleSchema;
export type ServerReadResponse = z.infer<typeof serverReadResponseSchema>;

export const serverUpdateRequestSchema = z
  .strictObject({
    name: serverNameSchema.optional(),
    visibility: serverVisibilitySchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { error: 'at least one field is required' });
export type ServerUpdateRequest = z.infer<typeof serverUpdateRequestSchema>;
export const serverUpdateResponseSchema = serverViewSchema;
export type ServerUpdateResponse = z.infer<typeof serverUpdateResponseSchema>;

export const memberListResponseSchema = pageResponseSchema(memberViewSchema);
export type MemberListResponse = z.infer<typeof memberListResponseSchema>;

export const memberUpdateRoleRequestSchema = z.strictObject({ role: memberRoleSchema });
export type MemberUpdateRoleRequest = z.infer<typeof memberUpdateRoleRequestSchema>;
export const memberUpdateRoleResponseSchema = memberViewSchema;
export type MemberUpdateRoleResponse = z.infer<typeof memberUpdateRoleResponseSchema>;

export const memberListBannedResponseSchema = pageResponseSchema(
  z.object({ userId: idSchema, displayName: z.string(), reason: z.string().nullable() }),
);
export type MemberListBannedResponse = z.infer<typeof memberListBannedResponseSchema>;

export const memberBanRequestSchema = z.strictObject({
  reason: trimmedText(0, BAN_REASON_MAX).optional(),
});
export type MemberBanRequest = z.infer<typeof memberBanRequestSchema>;

export const inviteViewSchema = z.object({
  id: idSchema,
  codeHint: z.string(),
  state: z.enum(['active', 'exhausted', 'expired', 'revoked']),
  uses: z.number().int().min(0),
  maxUses: z.number().int().nullable(),
  expiresAt: timestampSchema,
  createdBy: idSchema,
});
export type InviteView = z.infer<typeof inviteViewSchema>;
export const inviteListResponseSchema = pageResponseSchema(inviteViewSchema);
export type InviteListResponse = z.infer<typeof inviteListResponseSchema>;

export const inviteCreateRequestSchema = z.strictObject({
  maxUses: z.number().int().min(1).max(INVITE_MAX_USES).nullable().optional(),
  expiresInHours: z.number().int().min(1).max(INVITE_MAX_HOURS).default(INVITE_DEFAULT_HOURS),
});
export type InviteCreateRequest = z.infer<typeof inviteCreateRequestSchema>;
/** The only response that carries the invite code, shown once at creation. */
export const inviteCreateResponseSchema = inviteViewSchema.extend({ code: z.string() });
export type InviteCreateResponse = z.infer<typeof inviteCreateResponseSchema>;

export const auditEntryViewSchema = z.object({
  id: idSchema,
  at: timestampSchema,
  actorId: idSchema.nullable(),
  serverId: idSchema.nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  before: z.unknown(),
  after: z.unknown(),
});
export type AuditEntryView = z.infer<typeof auditEntryViewSchema>;
export const auditListResponseSchema = pageResponseSchema(auditEntryViewSchema);
export type AuditListResponse = z.infer<typeof auditListResponseSchema>;
