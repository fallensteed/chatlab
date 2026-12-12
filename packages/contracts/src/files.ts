import { z } from 'zod';
import { idSchema, timestampSchema, trimmedText } from './common';

const FILENAME_MAX = 255;
const CONTENT_TYPE_MAX = 255;

export const attachmentViewSchema = z.object({
  id: idSchema,
  filename: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int().min(0),
});
export type AttachmentView = z.infer<typeof attachmentViewSchema>;

/** The upper size bound is configuration, so the server checks it and answers PAYLOAD_TOO_LARGE. */
export const uploadCreateRequestSchema = z.strictObject({
  filename: trimmedText(1, FILENAME_MAX),
  contentType: trimmedText(1, CONTENT_TYPE_MAX),
  sizeBytes: z.number().int().min(1),
});
export type UploadCreateRequest = z.infer<typeof uploadCreateRequestSchema>;

export const uploadCreateResponseSchema = z.object({
  uploadId: idSchema,
  putUrl: z.url(),
  putHeaders: z.record(z.string(), z.string()),
  expiresAt: timestampSchema,
});
export type UploadCreateResponse = z.infer<typeof uploadCreateResponseSchema>;

export const uploadCompleteResponseSchema = attachmentViewSchema;
export type UploadCompleteResponse = z.infer<typeof uploadCompleteResponseSchema>;

export const uploadDownloadResponseSchema = z.object({ url: z.url(), expiresAt: timestampSchema });
export type UploadDownloadResponse = z.infer<typeof uploadDownloadResponseSchema>;
