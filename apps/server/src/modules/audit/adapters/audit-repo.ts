import { and, desc, eq, or, isNull, sql, type SQL } from 'drizzle-orm';
import type { Queryable } from '../../../db/client';
import type { AuditEntryInput, AuditRow } from '../domain/entry';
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
    channelId: entry.channelId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    requestId: entry.requestId,
    sourceAddress: entry.sourceAddress ?? null,
  });
}

/** Which entries a list returns; `visibleChannelIds` hides channel entries outside the set. */
export interface AuditQuery {
  serverId?: string;
  /** A sub-select of channel ids; entries of other channels are left out in the query. */
  visibleChannelIds?: SQL;
  after?: { at: Date; id: string };
  limit: number;
}

/** Lists entries newest first (by at desc, id), filtering in SQL so paging stays full. */
export async function listAuditEntries(tx: Queryable, query: AuditQuery): Promise<AuditRow[]> {
  const { serverId, visibleChannelIds, after } = query;
  return tx
    .select({
      id: auditEntry.id,
      at: auditEntry.at,
      actorId: auditEntry.actorId,
      serverId: auditEntry.serverId,
      action: auditEntry.action,
      targetType: auditEntry.targetType,
      targetId: auditEntry.targetId,
      before: auditEntry.before,
      after: auditEntry.after,
    })
    .from(auditEntry)
    .where(
      and(
        serverId ? eq(auditEntry.serverId, serverId) : undefined,
        visibleChannelIds &&
          or(isNull(auditEntry.channelId), sql`${auditEntry.channelId} in (${visibleChannelIds})`),
        after && sql`(${auditEntry.at}, ${auditEntry.id}) < (${after.at}, ${after.id})`,
      ),
    )
    .orderBy(desc(auditEntry.at), desc(auditEntry.id))
    .limit(query.limit);
}
