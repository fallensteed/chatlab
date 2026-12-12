// The audit module's public surface. Other modules may import only this file.
export { recordAudit } from './adapters/audit-repo';
export type { AuditEntryInput } from './domain/entry';
