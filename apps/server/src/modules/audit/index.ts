// The audit module's public surface. Other modules may import only this file.
export { listAuditEntries, recordAudit, type AuditQuery } from './adapters/audit-repo';
export type { AuditEntryInput } from './domain/entry';
export { toAuditView, type AuditRow, type AuditView } from './domain/entry';
