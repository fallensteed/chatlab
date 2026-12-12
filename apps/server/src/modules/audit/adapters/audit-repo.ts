import type { Queryable } from '../../../db/client';
import type { AuditEntryInput } from '../domain/entry';
import { auditEntry } from './schema';

/** Writes one audit row through the caller's handle, so a rollback removes it too. */
export async function recordAudit(tx: Queryable, entry: AuditEntryInput): Promise<void> {
  await tx.insert(auditEntry).values({
    at: entry.at,
    actorId: entry.actorId,
    serverId: entry.serverId ?? null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    requestId: entry.requestId,
    sourceAddress: entry.sourceAddress ?? null,
  });
}
