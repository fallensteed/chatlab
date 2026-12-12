import { describe, expect, it } from 'vitest';
import type { Queryable } from '../../../../src/db/client';
import { createUserRepo } from '../../../../src/modules/identity/adapters/user-repo';

describe('createUserRepo', () => {
  it('fails loudly when the database returns no row for an upsert', async () => {
    const emptyInsert = {
      insert: () => ({
        values: () => ({ onConflictDoUpdate: () => ({ returning: () => Promise.resolve([]) }) }),
      }),
    };
    const repo = createUserRepo(emptyInsert as unknown as Queryable);

    const upsert = repo.upsert(
      { issuer: 'i', subject: 's', displayName: 'n', email: null, isAppAdmin: false },
      new Date(),
    );

    await expect(upsert).rejects.toThrow('returned no row');
  });
});
