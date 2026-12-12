import type { UserRateLimiter } from '../../../http/user-rate-limit';
import type { SessionHook, SessionOf } from '../../servers';
import type { ChannelsDependencies } from '../domain/ports';

export interface ChannelRouteDependencies {
  channels: ChannelsDependencies;
  requireSession: SessionHook;
  sessionOf: SessionOf;
  writeLimiter: UserRateLimiter;
}

/** Route options naming the action id the registry check and `authorize` use. */
export const routeOptions = (deps: ChannelRouteDependencies, action: string) => ({
  config: { action },
  preHandler: deps.requireSession,
});
