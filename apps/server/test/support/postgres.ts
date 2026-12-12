import { expect } from 'vitest';

/** PostgreSQL error codes the constraint tests expect. */
export const UNIQUE_VIOLATION = '23505';
export const CHECK_VIOLATION = '23514';
export const FOREIGN_KEY_VIOLATION = '23503';

/** Drizzle wraps driver errors; the PostgreSQL error code sits on `cause`. */
function postgresCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: string } }).cause;
  return cause?.code;
}

/** Asserts that the write fails with the given PostgreSQL error code. */
export async function expectRejected(write: Promise<unknown>, code: string): Promise<void> {
  const error = await write.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(postgresCode(error)).toBe(code);
}
