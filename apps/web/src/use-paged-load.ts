import { useEffect, useState } from 'react';
import type { ApiResult } from './api';
import { useLoad } from './use-load';
import type { Loaded } from './use-load';

type Page<Item> = Readonly<{ items: readonly Item[]; nextCursor: string | null }>;

type MorePages<Item> = Readonly<{
  /** The first page these extra items follow; a reload makes a new first page and drops them. */
  after: Page<Item>;
  items: readonly Item[];
  nextCursor: string | null;
  isLoading: boolean;
  hasFailed: boolean;
}>;

export type PagedList<Item> = Readonly<{
  state: Loaded<Readonly<{ items: readonly Item[]; hasMore: boolean }>>;
  isLoadingMore: boolean;
  hasLoadMoreFailed: boolean;
  loadMore: () => void;
  reload: () => void;
}>;

type Fetcher<Item> = (cursor: string | null) => Promise<ApiResult<Page<Item>>>;

/** Starts loading the page after `settled` and stores the outcome in `setMore`. */
function fetchNextPage<Item>(
  fetchPage: Fetcher<Item>,
  settled: Pick<MorePages<Item>, 'after' | 'items'> & Readonly<{ nextCursor: string }>,
  setMore: (more: MorePages<Item>) => void,
): void {
  setMore({ ...settled, isLoading: true, hasFailed: false });
  void fetchPage(settled.nextCursor).then((answer) => {
    setMore(
      answer.ok
        ? {
            after: settled.after,
            items: [...settled.items, ...answer.data.items],
            nextCursor: answer.data.nextCursor,
            isLoading: false,
            hasFailed: false,
          }
        : { ...settled, isLoading: false, hasFailed: true },
    );
  });
}

/**
 * Loads the first page when `key` changes and again on `reload` (or when `reloadSignal`
 * says the data may be stale); `loadMore` appends the next page.
 */
export function usePagedLoad<Item>(
  fetchPage: Fetcher<Item>,
  key: string,
  reloadSignal: (listener: () => void) => () => void,
): PagedList<Item> {
  const first = useLoad(() => fetchPage(null), key);
  const { reload } = first;
  const [more, setMore] = useState<MorePages<Item> | null>(null);
  useEffect(() => reloadSignal(reload), [reloadSignal, reload]);

  if (first.state.status !== 'ready') {
    return {
      state: first.state,
      isLoadingMore: false,
      hasLoadMoreFailed: false,
      loadMore: noop,
      reload,
    };
  }
  const firstPage = first.state.data;
  const extra = more?.after === firstPage ? more : null;
  const nextCursor = extra === null ? firstPage.nextCursor : extra.nextCursor;
  const items = [...firstPage.items, ...(extra?.items ?? [])];
  const loadMore =
    nextCursor === null
      ? noop
      : (): void => {
          const settled = { after: firstPage, items: extra?.items ?? [], nextCursor };
          fetchNextPage(fetchPage, settled, setMore);
        };
  return {
    state: { status: 'ready', data: { items, hasMore: nextCursor !== null } },
    isLoadingMore: extra?.isLoading === true,
    hasLoadMoreFailed: extra?.hasFailed === true,
    loadMore,
    reload,
  };
}

function noop(): void {
  return undefined;
}
