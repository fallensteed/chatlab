import type { AuditEntryInput } from '../../audit';
import type { Caller } from '../../servers';

interface AppAction {
  action: string;
  targetType: 'user' | 'server' | 'setting';
  targetId?: string;
  before: unknown;
  after: unknown;
}

/** The audit entry of an app action: app-wide, so it names no server. */
export function appAuditOf(caller: Caller, now: Date, action: AppAction): AuditEntryInput {
  return { at: now, actorId: caller.userId, requestId: caller.requestId, ...action };
}
