// The files module's public surface. Other modules may import only this file.
import type { FastifyInstance } from 'fastify';
import type { UploadConfig } from '../../config';
import type { Database } from '../../db/client';
import { uuidV7 } from '../../db/uuid-v7';
import { createUserRateLimiter } from '../../http/user-rate-limit';
import type { SessionHook, SessionOf } from '../servers';
import { createUploadRepo } from './adapters/upload-repo';
import { createTransactionRunner } from './adapters/transaction';
import type { FilesDependencies, ObjectStore } from './domain/ports';
import { expireUploads } from './domain/use-cases/expire-uploads';
import { registerUploadRoutes } from './http/uploads';

export { upload } from './adapters/schema';
export { createAttachmentStore } from './adapters/attachment-store';
export { createS3ObjectStore } from './adapters/s3-object-store';
export type { ObjectStore } from './domain/ports';

export interface FilesOptions {
  requireSession: SessionHook;
  sessionOf: SessionOf;
  objectStore: ObjectStore;
  uploads: UploadConfig;
  now?: () => Date;
}

export interface Files {
  registerRoutes(app: FastifyInstance): void;
  /** The upload-expiry job. */
  expireUploads: () => Promise<void>;
}

/** Wires the upload use cases to the database and the object store and registers their routes. */
export function createFiles(db: Database, options: FilesOptions): Files {
  const now = options.now ?? (() => new Date());
  const { maxBytes, allowedTypes, maxPending, inlineTypes } = options.uploads;
  const files: FilesDependencies = {
    inTransaction: createTransactionRunner(db),
    objectStore: options.objectStore,
    limits: { maxBytes, allowedTypes, maxPending },
    inlineTypes,
    newId: () => uuidV7(),
    now,
  };
  const createLimiter = createUserRateLimiter({
    limitPerMinute: options.uploads.createRateLimitPerMinute,
    now,
  });
  return {
    expireUploads: () =>
      expireUploads({
        inTransaction: files.inTransaction,
        uploads: createUploadRepo(db),
        objectStore: options.objectStore,
        now,
      }),
    registerRoutes: (app) => {
      registerUploadRoutes(app, {
        files,
        requireSession: options.requireSession,
        sessionOf: options.sessionOf,
        createLimiter,
      });
    },
  };
}
