import type { FastifyRequest } from 'fastify';
import { ApiError } from '../../../http/errors';
import { callerOf, answering } from '../../../http/use-case-routes';
import { createUserRateLimiter } from '../../../http/user-rate-limit';
import { requireAllowed, type Caller, type SessionOf } from '../../servers';

export interface AdmissionLimits {
  openSocketsPerUser: number;
  upgradesPerMinute: number;
}

export interface UpgradeAdmission {
  /** preHandler: refuses an Origin other than the public one. */
  requireOrigin: (request: FastifyRequest) => Promise<void>;
  /** preHandler after sign-in: refuses a user who may not connect or is over a limit. */
  admit: (request: FastifyRequest) => Promise<void>;
  /** Counts a socket that opened; the returned function counts it closed. */
  opened(caller: Caller): () => void;
}

/** The checks made before a socket upgrade (docs/threat-model.md, realtime). */
export function createUpgradeAdmission(options: {
  publicOrigin: string;
  sessionOf: SessionOf;
  limits: AdmissionLimits;
  now: () => Date;
}): UpgradeAdmission {
  const upgradeLimiter = createUserRateLimiter({
    limitPerMinute: options.limits.upgradesPerMinute,
    now: options.now,
  });
  const openSockets = new Map<string, number>();
  const countOf = (userId: string): number => openSockets.get(userId) ?? 0;

  return {
    requireOrigin: (request) =>
      request.headers.origin === options.publicOrigin
        ? Promise.resolve()
        : Promise.reject(new ApiError('ORIGIN_REJECTED', 'Origin rejected')),
    admit: (request) =>
      answering(() => {
        const caller = callerOf(request, options.sessionOf);
        requireAllowed(caller, 'realtime.connect', {});
        upgradeLimiter.hit(caller.userId);
        if (countOf(caller.userId) >= options.limits.openSocketsPerUser) {
          throw new ApiError('RATE_LIMITED', 'Too many open connections');
        }
        return Promise.resolve();
      }),
    opened: (caller) => {
      openSockets.set(caller.userId, countOf(caller.userId) + 1);
      return () => {
        openSockets.set(caller.userId, countOf(caller.userId) - 1);
      };
    },
  };
}
