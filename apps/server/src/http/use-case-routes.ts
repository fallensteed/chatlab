import type { FastifyRequest } from 'fastify';
import { ApiError } from './errors';
import { ServerRuleError, type Caller, type SessionOf } from '../modules/servers';

/** The caller a session hook has accepted, as the use cases expect it. */
export function callerOf(request: FastifyRequest, sessionOf: SessionOf): Caller {
  const { user } = sessionOf(request);
  return {
    userId: user.id,
    displayName: user.displayName,
    userStatus: user.status,
    isAppAdmin: user.isAppAdmin,
    requestId: request.id,
  };
}

/** Runs a use case and turns its expected refusals into the documented error envelope. */
export async function answering<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ServerRuleError) throw new ApiError(error.code, error.message);
    throw error;
  }
}
