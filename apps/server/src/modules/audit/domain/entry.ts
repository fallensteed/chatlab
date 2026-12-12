/** What a caller supplies to record one audited action (docs/data-model.md, audit_entry). */
export interface AuditEntryInput {
  at: Date;
  actorId: string | null;
  serverId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  /** The channel the entry concerns, when the target resolves through one. */
  channelId?: string;
  before?: unknown;
  after?: unknown;
  requestId: string;
  /** Only `auth.*` actions carry the address; the table refuses it elsewhere. */
  sourceAddress?: string;
}

/** An audit row as stored, before it is shaped for a response. */
export interface AuditRow {
  id: string;
  at: Date;
  actorId: string | null;
  serverId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  before: unknown;
  after: unknown;
}

/** The response shape of one entry; it never carries `source_address` or an object key. */
export interface AuditView {
  id: string;
  at: string;
  actorId: string | null;
  serverId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  before: unknown;
  after: unknown;
}

function withoutObjectKey(detail: unknown): unknown {
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) return detail;
  return Object.fromEntries(Object.entries(detail).filter(([key]) => key !== 'objectKey'));
}

/** Shapes a stored row for the audit list responses. */
export function toAuditView(row: AuditRow): AuditView {
  return {
    id: row.id,
    at: row.at.toISOString(),
    actorId: row.actorId,
    serverId: row.serverId,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId ?? '',
    before: withoutObjectKey(row.before),
    after: withoutObjectKey(row.after),
  };
}
