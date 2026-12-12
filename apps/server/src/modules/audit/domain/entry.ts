/** What a caller supplies to record one audited action (docs/data-model.md, audit_entry). */
export interface AuditEntryInput {
  at: Date;
  actorId: string | null;
  serverId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  before?: unknown;
  after?: unknown;
  requestId: string;
  /** Only `auth.*` actions carry the address; the table refuses it elsewhere. */
  sourceAddress?: string;
}
