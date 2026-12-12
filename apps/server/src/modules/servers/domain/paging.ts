import { z } from 'zod';
import { ServerRuleError } from './errors';

/** One page of a keyset-ordered list, plus the cursor of the next page (null at the end). */
export interface Page<Item> {
  items: Item[];
  nextCursor: string | null;
}

const INVALID_CURSOR = new ServerRuleError('VALIDATION_FAILED', 'Cursor is not valid');

/** Packs a key (the sort columns of the last row) into an opaque cursor. */
export function encodeCursor(key: readonly string[]): string {
  return Buffer.from(JSON.stringify(key)).toString('base64url');
}

/** Unpacks a cursor of `size` strings; anything else is a validation failure. */
export function decodeCursor(cursor: string | undefined, size: number): string[] | undefined {
  if (cursor === undefined) return undefined;
  let key: unknown;
  try {
    key = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw INVALID_CURSOR;
  }
  const parsed = z.array(z.string()).length(size).safeParse(key);
  if (!parsed.success) throw INVALID_CURSOR;
  return parsed.data;
}

/** Cuts the extra row a repository fetched to learn whether another page follows. */
export function toPage<Row, Item>(
  rows: Row[],
  limit: number,
  toItem: (row: Row) => Item,
  keyOf: (row: Row) => string[],
): Page<Item> {
  const pageRows = rows.slice(0, limit);
  const last = pageRows.at(-1);
  const hasMore = rows.length > limit && last !== undefined;
  return { items: pageRows.map(toItem), nextCursor: hasMore ? encodeCursor(keyOf(last)) : null };
}
