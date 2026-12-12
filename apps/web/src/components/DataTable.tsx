import type { ReactElement, ReactNode } from 'react';
import { strings, messageFor } from '../strings';
import type { PagedList } from '../use-paged-load';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { Skeleton } from './Skeleton';

export type Column<Row> = Readonly<{ header: string; cell: (row: Row) => ReactNode }>;

type DataTableProps<Row> = Readonly<{
  caption: string;
  columns: readonly Column<Row>[];
  rowKey: (row: Row) => string;
  list: PagedList<Row>;
  loadingLabel: string;
  emptyMessage: string;
}>;

type RowsProps<Row> = Readonly<{
  caption: string;
  columns: readonly Column<Row>[];
  rowKey: (row: Row) => string;
  rows: readonly Row[];
}>;

function Rows<Row>({ caption, columns, rowKey, rows }: RowsProps<Row>): ReactElement {
  return (
    <table className="data-table">
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.header} scope="col">
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((column) => (
              <td key={column.header}>{column.cell(row)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LoadMore<Row>({ list }: Readonly<{ list: PagedList<Row> }>): ReactElement {
  return (
    <>
      {list.hasLoadMoreFailed ? <p role="alert">{strings.loadMoreFailed}</p> : null}
      <Button onClick={list.loadMore} disabled={list.isLoadingMore} aria-busy={list.isLoadingMore}>
        {strings.loadMore}
      </Button>
    </>
  );
}

/** A paged table that also draws its own skeleton, empty line, error with Retry and Load more. */
export function DataTable<Row>({
  loadingLabel,
  emptyMessage,
  list,
  ...table
}: DataTableProps<Row>): ReactElement {
  const { state } = list;
  if (state.status === 'loading') return <Skeleton label={loadingLabel} />;
  if (state.status === 'error') {
    return (
      <ErrorState
        message={messageFor(state.code)}
        requestId={state.requestId}
        onRetry={list.reload}
      />
    );
  }
  if (state.data.items.length === 0) return <EmptyState message={emptyMessage} />;
  return (
    <div className="table-wrap">
      <Rows {...table} rows={state.data.items} />
      {state.data.hasMore || list.hasLoadMoreFailed ? <LoadMore list={list} /> : null}
    </div>
  );
}
