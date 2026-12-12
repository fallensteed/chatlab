import {
  idSchema,
  uploadCompleteResponseSchema,
  uploadCreateRequestSchema,
  uploadCreateResponseSchema,
  uploadDownloadResponseSchema,
} from '@chatlab/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { answering, callerOf } from '../../../http/use-case-routes';
import type { UserRateLimiter } from '../../../http/user-rate-limit';
import type { SessionHook, SessionOf } from '../../servers';
import type { FilesDependencies } from '../domain/ports';
import { completeUpload } from '../domain/use-cases/complete';
import { createUpload } from '../domain/use-cases/create';
import { downloadLink } from '../domain/use-cases/download';

const CREATED = 201;
const channelParams = z.object({ channelId: idSchema });
const uploadParams = z.object({ uploadId: idSchema });

export interface UploadRouteDependencies {
  files: FilesDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  createLimiter: UserRateLimiter;
}

/** Registers the upload routes of docs/api.md#files. */
export function registerUploadRoutes(app: FastifyInstance, deps: UploadRouteDependencies): void {
  const { files } = deps;
  const options = (action: string) => ({ config: { action }, preHandler: deps.requireSession });
  app.post('/api/channels/:channelId/uploads', options('upload.create'), (request, reply) =>
    answering(async () => {
      const caller = callerOf(request, deps.sessionOf);
      deps.createLimiter.hit(caller.userId);
      const { channelId } = channelParams.parse(request.params);
      const body = uploadCreateRequestSchema.parse(request.body);
      const created = await createUpload(files, caller, channelId, body);
      return reply.status(CREATED).send(uploadCreateResponseSchema.parse(created));
    }),
  );
  app.post('/api/uploads/:uploadId/complete', options('upload.complete'), (request) =>
    answering(async () => {
      const { uploadId } = uploadParams.parse(request.params);
      const caller = callerOf(request, deps.sessionOf);
      return uploadCompleteResponseSchema.parse(await completeUpload(files, caller, uploadId));
    }),
  );
  app.get('/api/uploads/:uploadId/download', options('upload.read'), (request) =>
    answering(async () => {
      const { uploadId } = uploadParams.parse(request.params);
      const caller = callerOf(request, deps.sessionOf);
      return uploadDownloadResponseSchema.parse(await downloadLink(files, caller, uploadId));
    }),
  );
}
