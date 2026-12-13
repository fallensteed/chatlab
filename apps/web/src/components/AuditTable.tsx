import type { ReactElement } from 'react';
import type { AuditEntryView } from '@chatlab/contracts';
import { formatTime } from '../format-time';
import { auditStrings } from '../strings';
import type { PagedList } from '../use-paged-load';
import { DataTable } from './DataTable';
import type { Column } from './DataTable';

type AuditTableProps = Readonly<{
  caption: string;
  list: PagedList<AuditEntryView>;
  loadingLabel: string;
  emptyMessage: string;
  /** Marks the viewer's own entries with "You". */
  userId: string;
}>;

function actorLabel(entry: AuditEntryView, userId: string): string {
  if (entry.actorId === null) return auditStrings.system;
  return entry.actorId === userId ? auditStrings.you : entry.actorId;
}

/** Paged activity log: when, who, action and target id; names are never looked up, so nothing private leaks. */
export function AuditTable({ userId, ...table }: AuditTableProps): ReactElement {
  const columns: readonly Column<AuditEntryView>[] = [
    { header: auditStrings.atColumn, cell: (entry) => formatTime(entry.at) },
    { header: auditStrings.actorColumn, cell: (entry) => actorLabel(entry, userId) },
    { header: auditStrings.actionColumn, cell: (entry) => entry.action },
    { header: auditStrings.targetColumn, cell: (entry) => entry.targetId },
  ];
  return <DataTable {...table} columns={columns} rowKey={(entry) => entry.id} />;
}
