import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { recordAudit } from '../../../../src/modules/audit';
import { auditEntry } from '../../../../src/modules/audit/adapters/schema';
import { useTestDatabase } from '../../../support/db';

const entry = {
  at: new Date('2026-01-01T00:00:00Z'),
  actorId: null,
  action: 'app.settings.update',
  targetType: 'settings',
  requestId: 'req-1',
};

describe('recordAudit', () => {
  const database = useTestDatabase();

  it('writes one row in the caller transaction', async () => {
    await database.db.transaction((tx) => recordAudit(tx, entry));

    const rows = await database.db.select().from(auditEntry);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'app.settings.update', requestId: 'req-1' });
  });

  it('leaves no row when the transaction rolls back', async () => {
    const failing = database.db.transaction(async (tx) => {
      await recordAudit(tx, entry);
      await tx.execute(sql`SELECT 1/0`);
    });

    await expect(failing).rejects.toThrow();
    expect(await database.db.select().from(auditEntry)).toHaveLength(0);
  });
});
