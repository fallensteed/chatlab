import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import type { ErrorCode, ErrorResponse } from '@chatlab/contracts';

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  ORIGIN_REJECTED: 403,
  USER_DISABLED: 403,
  SERVER_DISABLED: 403,
  BANNED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  LAST_OWNER: 409,
  IDEMPOTENCY_CONFLICT: 409,
  UPLOAD_REJECTED: 409,
  UPLOAD_NOT_READY: 409,
  INVITE_INVALID: 410,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  UNAVAILABLE: 503,
};

type ValidationDetail = NonNullable<ErrorResponse['error']['details']>[number];

/** An expected failure that maps to one documented error code. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: ValidationDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Sends the one error envelope with the request's id. */
export function sendError(
  request: FastifyRequest,
  reply: FastifyReply,
  error: ApiError,
): FastifyReply {
  const body: ErrorResponse = {
    error: {
      code: error.code,
      message: error.message,
      requestId: request.id,
      ...(error.details && { details: error.details }),
    },
  };
  return reply.status(STATUS_BY_CODE[error.code]).send(body);
}

function validationDetails(error: ZodError): ValidationDetail[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), issue: issue.code }));
}

/** Name and Postgres code only: drizzle messages carry the SQL and bound params (user content). */
function describeUnexpected(error: unknown): { errorName: string; postgresCode?: string } {
  const name = error instanceof Error ? error.constructor.name : typeof error;
  const code = [error, (error as { cause?: unknown } | null)?.cause]
    .map((candidate) => (candidate as { code?: unknown } | null)?.code)
    .find((value): value is string => typeof value === 'string');
  return { errorName: name, ...(code && { postgresCode: code }) };
}

function toApiError(error: unknown, request: FastifyRequest): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    return new ApiError('VALIDATION_FAILED', 'Request failed validation', validationDetails(error));
  }
  if ((error as FastifyError).statusCode === 400) {
    return new ApiError('VALIDATION_FAILED', 'Request could not be parsed');
  }
  request.log.error(describeUnexpected(error), 'unexpected error');
  return new ApiError('INTERNAL', 'Unexpected error');
}

/** Fastify error handler: every failure leaves as the documented envelope. */
export function handleError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  return sendError(request, reply, toApiError(error, request));
}

/** Answers unknown routes with NOT_FOUND. */
export function handleNotFound(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return sendError(request, reply, new ApiError('NOT_FOUND', 'Not found'));
}
